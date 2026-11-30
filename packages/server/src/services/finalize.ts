import { assertTransition, computeCredit, enrollmentTransitions, formatDistance, formatGoal, settlePool, type SettlementEntry, type SettlementResult } from '@milecrew/core';
import { type Actor, type Db, many, one } from '../db/pool';
import { AppError, notFound } from '../errors';
import { REVIEW_WINDOW_HOURS, transitionChallenge, nextInSeries } from './challenges';
import { track } from './events';
import { acct, post } from './ledger';
import { decideForMarket } from './markets';
import { enqueue } from './notifications';
import { refundIntent } from './payments';
import { audit, randomCode, sha256 } from './util';

/**
 * Lifecycle job: published → active at start; active → review at end. Safe to run repeatedly.
 */
export async function advanceLifecycles(db: Db, now = new Date()) {
  const toActive = await many<{ id: string }>(db, `select id from challenges where status='published' and start_at <= $1`, [now]);
  for (const c of toActive) await transitionChallenge(db, c.id, 'active', { actorId: null, reason: 'start time reached' });
  const toReview = await many<{ id: string }>(db, `select id from challenges where status='active' and end_at <= $1`, [now]);
  for (const c of toReview) await transitionChallenge(db, c.id, 'review', { actorId: null, reason: 'end time reached' });
  return { activated: toActive.length, toReview: toReview.length };
}

/**
 * Finalize a challenge: decide each enrollment from APPROVED credits, settle the paid pool, resolve rewards and
 * cause obligations, then mark finalized. Idempotent and safe under concurrent workers (advisory lock + unique
 * settlement per challenge). Waits for the upload grace period and for pending reviews (up to the review window).
 */
export async function finalizeChallenge(db: Db, challengeId: string, opts: { actor?: Actor | null; now?: Date; force?: boolean } = {}) {
  const now = opts.now ?? new Date();
  await db.query(`select pg_advisory_xact_lock(hashtext('finalize:' || $1))`, [challengeId]);
  const c = await one<any>(db, 'select * from challenges where id=$1 for update', [challengeId]);
  if (!c) throw notFound('Challenge');
  if (c.status === 'finalized') {
    const s = await one<any>(db, 'select * from settlements where challenge_id=$1', [challengeId]);
    return { alreadyFinalized: true, settlement: s?.result ?? null };
  }
  if (c.status === 'cancelled') return { cancelled: true };
  if (c.status === 'active' && c.end_at <= now) await transitionChallenge(db, c.id, 'review', { actorId: null, reason: 'end time reached' });
  else if (c.status !== 'review') throw new AppError('invalid', `Challenge is ${c.status}; it can be finalized after it ends`);

  const graceEnd = new Date(c.end_at.getTime() + c.grace_minutes * 60_000);
  if (now < graceEnd && !opts.force) return { blocked: 'upload_grace', until: graceEnd.toISOString() };
  const pending = await one<{ n: number }>(db, `select count(distinct cc.activity_id)::int n from challenge_credits cc join enrollments e on e.id=cc.enrollment_id where e.challenge_id=$1 and cc.status='provisional'`, [c.id]);
  const reviewDeadline = new Date(graceEnd.getTime() + REVIEW_WINDOW_HOURS * 3600_000);
  if (pending!.n > 0 && now < reviewDeadline && !opts.force) return { blocked: 'pending_reviews', count: pending!.n, until: reviewDeadline.toISOString() };

  // Paid entries that never captured are not part of the challenge
  if (c.mode === 'paid') {
    const unpaid = await many<any>(db, `select e.id from enrollments e left join payment_intents p on p.enrollment_id=e.id where e.challenge_id=$1 and e.status='registered'`, [c.id]);
    for (const u of unpaid) {
      await db.query(`update enrollments set status='cancelled', status_reason='payment_not_completed' where id=$1`, [u.id]);
      const pi = await one<any>(db, 'select id from payment_intents where enrollment_id=$1', [u.id]);
      if (pi) await refundIntent(db, pi.id, 'payment_not_completed');
    }
  }

  const ens = await many<any>(db, `select e.*, coalesce((select sum(credited_m) from challenge_credits cc where cc.enrollment_id=e.id and cc.status='approved'),0)::int approved_m,
      p.locale, p.units, p.time_zone from enrollments e join profiles p on p.user_id=e.user_id where e.challenge_id=$1 and e.status in ('active','registered') order by e.id`, [c.id]);
  const outcomes: { enrollmentId: string; userId: string; status: 'completed' | 'missed'; approvedM: number; goalM: number; completedAt: Date | null }[] = [];
  for (const e of ens) {
    const to = e.approved_m >= e.goal_m ? 'completed' : 'missed';
    if (e.status === 'registered') assertTransition('enrollment', enrollmentTransitions, 'registered', 'active');
    await db.query(`update enrollments set status=$2, finalized_at=$3 where id=$1`, [e.id, to, now]);
    outcomes.push({ enrollmentId: e.id, userId: e.user_id, status: to, approvedM: e.approved_m, goalM: e.goal_m, completedAt: e.goal_reached_at });
    await track(db, { name: to === 'completed' ? 'challenge_finished' : 'challenge_missed', userId: e.user_id, challengeId: c.id, dedupeKey: `final:${e.id}` });
  }

  let settlement: SettlementResult | null = null;
  if (c.mode === 'paid') settlement = await settlePaidPool(db, c, opts.actor ?? null);
  if (c.mode === 'sponsor') await resolveSponsorRewards(db, c);
  if (c.mode === 'cause') await recordCauseObligation(db, c, outcomes.filter((o) => o.status === 'completed').length);

  await transitionChallenge(db, c.id, 'finalized', { actorId: opts.actor?.userId ?? null, actorRole: opts.actor ? 'admin' : 'system', reason: opts.force ? 'manual finalization (forced)' : 'grace and review complete' });

  const next = await nextInSeries(db, c.id);
  const crewName = (await one<any>(db, 'select name from crews where id=$1', [c.crew_id]))?.name ?? c.title;
  for (const e of ens) {
    const o = outcomes.find((x) => x.enrollmentId === e.id)!;
    await enqueue(db, { userId: e.user_id, template: 'result_ready', kind: 'transactional', dedupeKey: `result:${e.id}`, link: `/c/${c.slug}`, vars: { crew: crewName, distance: formatDistance(o.approvedM, e.units, e.locale), goal: formatGoal(o.goalM, e.units, e.locale) } });
    if (next && next.mode === 'free') {
      await enqueue(db, { userId: e.user_id, template: 'next_week_invite', kind: 'reminder', dedupeKey: `nextweek:${e.id}`, link: `/c/${next.slug}`, vars: { crew: crewName, challenge: next.title, start: new Intl.DateTimeFormat(e.locale, { timeZone: e.time_zone, weekday: 'long', hour: 'numeric', minute: '2-digit' }).format(next.start_at) } });
    }
  }
  return { finalized: true, outcomes, settlement };
}

/** Settle a paid pool exactly once. Inputs, rule version and fee calculation are snapshotted. */
export async function settlePaidPool(db: Db, c: any, actor: Actor | null): Promise<SettlementResult> {
  const existing = await one<any>(db, 'select result from settlements where challenge_id=$1', [c.id]);
  if (existing) return existing.result;
  const pool = await one<any>(db, 'select * from paid_pools where challenge_id=$1', [c.id]);
  const rule = await one<any>(db, 'select id, version from rule_versions where challenge_id=$1 order by version desc limit 1', [c.id]);
  // Only captured entries are in the pool
  const rows = await many<any>(db, `select e.id, e.user_id, e.status, e.goal_reached_at, p.id intent_id, p.amount_minor,
      coalesce((select sum(credited_m) from challenge_credits cc where cc.enrollment_id=e.id and cc.status='approved'),0)::int approved_m, e.goal_m
    from enrollments e join payment_intents p on p.enrollment_id=e.id and p.status='captured' where e.challenge_id=$1 order by e.id`, [c.id]);
  const entries: SettlementEntry[] = rows.map((r) => ({ enrollmentId: r.id, userId: r.user_id, outcome: r.status === 'completed' ? 'finished' : r.status === 'disqualified' ? 'disqualified' : 'missed', completedAt: r.goal_reached_at?.getTime() ?? null }));
  const result = settlePool({ currency: pool.currency, entryMinor: pool.entry_minor, feeBps: pool.fee_bps }, entries, { cancelled: c.status === 'cancelled' });
  const inputs = { ruleVersion: rule?.version, pool: { currency: pool.currency, entryMinor: pool.entry_minor, feeBps: pool.fee_bps, paramsVersion: pool.params_version }, credits: rows.map((r) => ({ enrollmentId: r.id, approvedM: r.approved_m, goalM: r.goal_m, outcome: r.status })) };
  const s = await one<any>(db, `insert into settlements(challenge_id, rule_version_id, inputs, result, inputs_hash, is_test, created_by) values ($1,$2,$3,$4,$5,$6,$7) on conflict (challenge_id) do nothing returning id`,
    [c.id, rule?.id ?? null, JSON.stringify(inputs), JSON.stringify(result), sha256(JSON.stringify(inputs)), pool.environment === 'sandbox', actor?.userId ?? null]);
  if (!s) return (await one<any>(db, 'select result from settlements where challenge_id=$1', [c.id])).result;
  const isTest = pool.environment === 'sandbox';
  const cur = pool.currency;
  if (result.scenario !== 'normal') {
    // Full refunds to the original payment method
    for (const r of rows) await refundIntentKeepStatus(db, r.intent_id, `settlement:${result.scenario}`);
  } else {
    for (const l of result.lines) {
      if (l.returnMinor > 0) await post(db, { kind: 'refund', idempotencyKey: `settle:return:${l.enrollmentId}`, challengeId: c.id, isTest, memo: 'entry returned (goal cleared)', postings: [
        { account: acct.pool(c.id), amountMinor: l.returnMinor, currency: cur, userId: l.userId }, { account: acct.payable(l.userId), amountMinor: -l.returnMinor, currency: cur, userId: l.userId }] });
      if (l.bonusMinor > 0) await post(db, { kind: 'bonus', idempotencyKey: `settle:bonus:${l.enrollmentId}`, challengeId: c.id, isTest, memo: 'bonus share', postings: [
        { account: acct.pool(c.id), amountMinor: l.bonusMinor, currency: cur, userId: l.userId }, { account: acct.payable(l.userId), amountMinor: -l.bonusMinor, currency: cur, userId: l.userId }] });
      if (l.totalMinor > 0) await queuePayout(db, s.id, l.userId, l.totalMinor, cur, isTest, `payout:${l.enrollmentId}`);
    }
    if (result.feeMinor > 0) await post(db, { kind: 'fee', idempotencyKey: `settle:fee:${c.id}`, challengeId: c.id, isTest, memo: `${pool.fee_bps} bps of forfeits`, postings: [
      { account: acct.pool(c.id), amountMinor: result.feeMinor, currency: cur }, { account: acct.fees, amountMinor: -result.feeMinor, currency: cur }] });
  }
  await audit(db, { actorId: actor?.userId ?? null, actorRole: actor ? 'admin' : 'system', action: 'settlement.create', entityType: 'challenge', entityId: c.id, reason: `settled (${result.scenario})`, after: { feeMinor: result.feeMinor, paidOutMinor: result.paidOutMinor, collectedMinor: result.collectedMinor } });
  return result;
}

async function refundIntentKeepStatus(db: Db, intentId: string, reason: string) {
  const before = await one<any>(db, 'select enrollment_id from payment_intents where id=$1', [intentId]);
  const st = await one<any>(db, 'select status, status_reason from enrollments where id=$1', [before.enrollment_id]);
  await refundIntent(db, intentId, reason);
  // settlement refunds keep the runner's completed/missed outcome (refundIntent cancels only open entries)
  await db.query('update enrollments set status=$2, status_reason=$3 where id=$1', [before.enrollment_id, st.status, st.status_reason]);
}

/** Payout country and identity are checked at the payout checkpoint, never earlier. */
async function queuePayout(db: Db, settlementId: string, userId: string, amount: number, currency: string, isTest: boolean, key: string) {
  const prof = await one<any>(db, 'select payout_country from profiles where user_id=$1', [userId]);
  let status = 'queued';
  let lastError: string | null = null;
  if (!prof?.payout_country) { status = 'pending_identity'; lastError = 'payout country and identity check required'; }
  else {
    const d = await decideForMarket(db, prof.payout_country, 'withdrawal', { currency });
    if (!d.allowed) { status = 'blocked_country'; lastError = `withdrawal unavailable: ${d.reason}`; }
  }
  await db.query(`insert into payout_jobs(settlement_id, user_id, amount_minor, currency, status, last_error, idempotency_key, is_test) values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict (idempotency_key) do nothing`,
    [settlementId, userId, amount, currency, status, lastError, key, isTest]);
}

/** Process queued payouts through the sandbox provider. Balance stays owed (payable) until sent. */
export async function processPayouts(db: Db, opts: { failUserIds?: string[] } = {}) {
  const jobs = await many<any>(db, `select * from payout_jobs where status in ('queued','failed') and attempts < 5 order by created_at for update skip locked limit 50`);
  let sent = 0, failed = 0;
  for (const j of jobs) {
    if (opts.failUserIds?.includes(j.user_id)) {
      await db.query(`update payout_jobs set status='failed', attempts=attempts+1, last_error='sandbox: payout rejected by provider', updated_at=now() where id=$1`, [j.id]);
      failed++;
      continue;
    }
    await post(db, { kind: 'payout', idempotencyKey: `payout_sent:${j.id}`, isTest: j.is_test, memo: 'sandbox payout', postings: [
      { account: acct.payable(j.user_id), amountMinor: j.amount_minor, currency: j.currency, userId: j.user_id }, { account: acct.clearing, amountMinor: -j.amount_minor, currency: j.currency }] });
    await db.query(`update payout_jobs set status='sent', attempts=attempts+1, updated_at=now(), last_error=null where id=$1`, [j.id]);
    sent++;
  }
  return { sent, failed };
}

async function resolveSponsorRewards(db: Db, c: any) {
  const camp = await one<any>(db, 'select * from campaigns where challenge_id=$1 for update', [c.id]);
  if (!camp) return;
  const ens = await many<any>(db, `select id, user_id, status, reward_eligible from enrollments where challenge_id=$1 and status in ('completed','missed','disqualified')`, [c.id]);
  for (const e of ens) {
    let ent = await one<any>(db, 'select * from reward_entitlements where enrollment_id=$1', [e.id]);
    if (e.status === 'completed' && e.reward_eligible && !ent && camp.allocation === 'guaranteed') {
      ent = await one<any>(db, `insert into reward_entitlements(campaign_id, enrollment_id, status) values ($1,$2,'earned') on conflict (enrollment_id) do nothing returning *`, [camp.id, e.id]);
    } else if (ent && ent.status === 'reserved') {
      ent = await one<any>(db, `update reward_entitlements set status=$2, updated_at=now() where id=$1 returning *`, [ent.id, e.status === 'completed' ? 'earned' : 'void']);
    }
    if (ent?.status === 'earned') {
      const f = await one<any>(db, `insert into fulfillments(entitlement_id, status, code, issued_at, expires_at, is_test) values ($1,'issued',$2, now(), now() + interval '60 days', $3) on conflict (entitlement_id) do nothing returning id`, [ent.id, `TEST-${randomCode(8).toUpperCase()}`, camp.is_test]);
      if (f) {
        const sp = await one<any>(db, 'select name from organizations where id=$1', [camp.sponsor_id]);
        await enqueue(db, { userId: e.user_id, template: 'reward_issued', kind: 'transactional', dedupeKey: `reward:${ent.id}`, link: `/c/${c.slug}`, vars: { sponsor: sp.name, challenge: c.title, reward: camp.reward_description } });
      }
    }
  }
}

async function recordCauseObligation(db: Db, c: any, finishers: number) {
  const camp = await one<any>(db, 'select * from campaigns where challenge_id=$1', [c.id]);
  if (!camp) return;
  const amount = Math.min(camp.cap_minor ?? Number.MAX_SAFE_INTEGER, (camp.rate_minor ?? 0) * finishers);
  await db.query(`insert into cause_ledger(campaign_id, kind, amount_minor, currency, note, idempotency_key) values ($1,'obligation',$2,$3,$4,$5) on conflict (idempotency_key) do nothing`,
    [camp.id, amount, camp.currency, `${finishers} finishers × rate, capped`, `obligation:${camp.id}`]);
}

/**
 * A review decision after finalization. Outcome changes are recorded and audited; any money movement is only
 * PROPOSED here (reviewers have no financial permission). Finance/admin approve proposals with approveAdjustment().
 *  - missed → completed (late approval): proposal to pay entry + original per-finisher bonus, funded by the platform.
 *  - completed but now below goal: proposal to hold unsent payouts. No clawback of money already sent.
 */
export async function applyPostFinalizationCorrections(db: Db, actor: Actor, activityId: string) {
  const act = await one<any>(db, 'select * from activities where id=$1', [activityId]);
  const affected = await many<any>(db, `select e.*, c.mode from enrollments e join challenges c on c.id=e.challenge_id
    where e.user_id=$1 and c.status='finalized' and c.start_at < $3 and c.end_at > $2 and e.status in ('completed','missed')`, [act.user_id, act.started_at, act.ended_at]);
  const results: any[] = [];
  for (const e of affected) {
    const c = await one<any>(db, 'select * from challenges where id=$1', [e.challenge_id]);
    const r = computeCredit({ source: act.source, startedAt: act.started_at.getTime(), endedAt: act.ended_at.getTime(), distanceM: act.reported_distance_m, movingS: act.moving_s, segments: act.segments, submittedAt: act.submitted_at.getTime() },
      { windowStart: c.start_at.getTime(), windowEnd: c.end_at.getTime(), joinedAt: e.joined_at.getTime(), acceptedSources: c.accepted_sources, graceMinutes: c.grace_minutes, financial: c.mode === 'paid' || c.mode === 'sponsor' });
    const status = act.status === 'accepted' ? 'approved' : 'void';
    if (r.creditedM > 0) await db.query(`insert into challenge_credits(enrollment_id, activity_id, credited_m, reasons, status) values ($1,$2,$3,$4,$5) on conflict (enrollment_id, activity_id) do update set status=excluded.status, credited_m=excluded.credited_m, computed_at=now()`, [e.id, act.id, r.creditedM, r.reasons, status]);
    const tot = (await one<any>(db, `select coalesce(sum(credited_m),0)::int s from challenge_credits where enrollment_id=$1 and status='approved'`, [e.id])).s;
    const settlement = await one<any>(db, 'select id, result from settlements where challenge_id=$1', [c.id]);
    const line = settlement ? (settlement.result as SettlementResult).lines.find((l) => l.enrollmentId === e.id) : null;
    if (e.status === 'missed' && tot >= e.goal_m) {
      assertTransition('enrollment', enrollmentTransitions, 'missed', 'completed');
      await db.query(`update enrollments set status='completed', goal_reached_at=coalesce(goal_reached_at, now()), status_reason='late_review_approval' where id=$1`, [e.id]);
      await audit(db, { actorId: actor.userId, actorRole: 'reviewer', action: 'enrollment.late_completion', entityType: 'enrollment', entityId: e.id, reason: 'run approved after finalization', before: { status: 'missed' }, after: { status: 'completed' } });
      if (settlement && line && (settlement.result as SettlementResult).scenario === 'normal') {
        const res = settlement.result as SettlementResult;
        const amount = res.entryMinor + res.perFinisherBonusMinor;
        await db.query(`insert into settlement_adjustments(settlement_id, enrollment_id, kind, reason, amount_minor, idempotency_key, actor_id) values ($1,$2,'late_completion','late approval: entry + original per-finisher bonus, platform-funded',$3,$4,$5) on conflict (idempotency_key) do nothing`,
          [settlement.id, e.id, amount, `adj:${settlement.id}:${e.id}`, actor.userId]);
        results.push({ enrollmentId: e.id, proposedMinor: amount });
      }
    } else if (e.status === 'completed' && tot < e.goal_m) {
      await audit(db, { actorId: actor.userId, actorRole: 'reviewer', action: 'enrollment.completion_disputed', entityType: 'enrollment', entityId: e.id, reason: 'approved run reversed after finalization; outcome held for finance review' });
      if (settlement && line) {
        await db.query(`insert into settlement_adjustments(settlement_id, enrollment_id, kind, reason, amount_minor, idempotency_key, actor_id) values ($1,$2,'hold_payout','completion disputed — hold unsent payout, no clawback',0,$3,$4) on conflict (idempotency_key) do nothing`,
          [settlement.id, e.id, `hold:${settlement.id}:${e.id}:${activityId}`, actor.userId]);
        results.push({ enrollmentId: e.id, proposedHold: true });
      }
    }
  }
  return results;
}

/** Finance/admin decision on a proposed adjustment. Runs as a privileged server operation; audited; idempotent. */
export async function decideAdjustment(db: Db, actor: Actor, adjustmentId: string, decision: 'approve' | 'reject', reason: string) {
  if (!actor.roles.includes('finance') && !actor.roles.includes('admin')) throw new AppError('forbidden', 'Finance role required');
  const a = await one<any>(db, `select sa.*, s.challenge_id, s.result, s.is_test, e.user_id from settlement_adjustments sa join settlements s on s.id=sa.settlement_id join enrollments e on e.id=sa.enrollment_id where sa.id=$1 for update of sa`, [adjustmentId]);
  if (!a) throw notFound('Adjustment');
  if (a.status !== 'proposed') return { already: a.status };
  if (a.actor_id === actor.userId) throw new AppError('forbidden', 'The proposer cannot approve their own adjustment');
  if (decision === 'reject') {
    await db.query(`update settlement_adjustments set status='rejected', approved_by=$2, decided_at=now() where id=$1`, [a.id, actor.userId]);
  } else if (a.kind === 'late_completion') {
    const cur = (a.result as SettlementResult).currency;
    const t = await post(db, { kind: 'adjustment', idempotencyKey: `adj_post:${a.id}`, challengeId: a.challenge_id, isTest: a.is_test, createdBy: actor.userId, memo: a.reason, postings: [
      { account: acct.adjustments, amountMinor: a.amount_minor, currency: cur }, { account: acct.payable(a.user_id), amountMinor: -a.amount_minor, currency: cur, userId: a.user_id }] });
    await queuePayout(db, a.settlement_id, a.user_id, a.amount_minor, cur, a.is_test, `payout:adj:${a.id}`);
    await db.query(`update settlement_adjustments set status='posted', txn_id=$2, approved_by=$3, decided_at=now() where id=$1`, [a.id, t.id, actor.userId]);
  } else {
    await db.query(`update payout_jobs set status='failed', last_error='held: completion disputed after finalization' where user_id=$1 and settlement_id=$2 and status in ('queued','pending_identity','failed')`, [a.user_id, a.settlement_id]);
    await db.query(`update settlement_adjustments set status='posted', approved_by=$2, decided_at=now() where id=$1`, [a.id, actor.userId]);
  }
  await audit(db, { actorId: actor.userId, actorRole: 'finance', action: `adjustment.${decision}`, entityType: 'settlement_adjustment', entityId: a.id, reason, after: { kind: a.kind, amountMinor: a.amount_minor } });
  return { status: decision === 'approve' ? 'posted' : 'rejected' };
}

/** Runner claims an issued reward. Atomic: a second claim is a no-op. */
export async function claimReward(db: Db, actor: Actor, fulfillmentId: string) {
  const f = await one<any>(db, `update fulfillments f set status='claimed', claimed_at=now() from reward_entitlements re join enrollments e on e.id=re.enrollment_id
    where f.id=$1 and f.entitlement_id=re.id and e.user_id=$2 and f.status='issued' and (f.expires_at is null or f.expires_at > now()) returning f.*`, [fulfillmentId, actor.userId]);
  if (!f) {
    const cur = await one<any>(db, `select f.status from fulfillments f join reward_entitlements re on re.id=f.entitlement_id join enrollments e on e.id=re.enrollment_id where f.id=$1 and e.user_id=$2`, [fulfillmentId, actor.userId]);
    if (!cur) throw notFound('Reward');
    if (cur.status === 'claimed') return { alreadyClaimed: true };
    throw new AppError('invalid', `Reward is ${cur.status}`);
  }
  await track(db, { name: 'reward_claimed', userId: actor.userId, dedupeKey: `claim:${fulfillmentId}` });
  return { claimed: true, code: f.code };
}

export async function myRewards(db: Db, actor: Actor) {
  return many<any>(db, `select f.id, f.status, f.code, f.expires_at, f.is_test, camp.reward_description, s.name sponsor, c.title challenge from fulfillments f join reward_entitlements re on re.id=f.entitlement_id
    join enrollments e on e.id=re.enrollment_id join campaigns camp on camp.id=re.campaign_id join organizations s on s.id=camp.sponsor_id join challenges c on c.id=e.challenge_id where e.user_id=$1`, [actor.userId]);
}
