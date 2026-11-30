import { type Actor, type Db, many, one } from '../db/pool';
import { AppError, notFound, forbidden } from '../errors';
import { cancel } from './challenges';
import { refundIntent } from './payments';
import { audit, randomCode } from './util';
import { track } from './events';

/** Cancel a challenge (ops): enrollments cancelled, paid entries refunded in full, rewards voided, runners told why. */
export async function cancelChallenge(db: Db, actor: Actor, challengeId: string, reason: string) {
  const r = await cancel(db, actor, challengeId, reason);
  const intents = await many<any>(db, `select p.id from payment_intents p join enrollments e on e.id=p.enrollment_id where e.challenge_id=$1 and p.status in ('created','authorized','captured')`, [challengeId]);
  for (const i of intents) await refundIntent(db, i.id, 'challenge_cancelled');
  return { ...r, refunds: intents.length };
}

export async function moderateProfile(db: Db, actor: Actor, userId: string, status: 'ok' | 'hidden' | 'suspended', reason: string) {
  if (!actor.roles.includes('admin') && !actor.roles.includes('support')) throw forbidden();
  const before = await one<any>(db, 'select moderation_status, display_name from profiles where user_id=$1', [userId]);
  if (!before) throw notFound('Profile');
  await db.query('update profiles set moderation_status=$2 where user_id=$1', [userId, status]);
  if (status === 'suspended') await db.query('update sessions set revoked_at=now() where user_id=$1 and revoked_at is null', [userId]);
  await audit(db, { actorId: actor.userId, actorRole: actor.roles[0], action: 'profile.moderate', entityType: 'user', entityId: userId, reason, before, after: { moderation_status: status } });
}

export async function resolveSupportCase(db: Db, actor: Actor, id: string, resolution: string) {
  await db.query(`update support_cases set status='resolved', resolution=$2, resolved_at=now() where id=$1`, [id, resolution]);
  await audit(db, { actorId: actor.userId, actorRole: 'support', action: 'support.resolve', entityType: 'support_case', entityId: id, reason: resolution });
}

export async function openSupportCase(db: Db, userId: string | null, subject: string, body: string) {
  if (subject.trim().length < 3 || body.trim().length < 5) throw new AppError('invalid', 'Tell us a bit more');
  return one<any>(db, 'insert into support_cases(user_id, subject, body) values ($1,$2,$3) returning id', [userId, subject.slice(0, 120), body.slice(0, 4000)]);
}

export async function approveCampaign(db: Db, actor: Actor, campaignId: string, reason: string) {
  if (!actor.roles.includes('admin')) throw forbidden();
  await db.query(`update campaigns set status='approved' where id=$1`, [campaignId]);
  await audit(db, { actorId: actor.userId, actorRole: 'admin', action: 'campaign.approve', entityType: 'campaign', entityId: campaignId, reason });
}

/** Cause ledger entries by finance/admin: sent funds and beneficiary confirmation (with redacted receipt link). */
export async function recordCauseEntry(db: Db, actor: Actor, campaignId: string, kind: 'sent' | 'beneficiary_confirmed', amountMinor: number, note: string, receiptUrl?: string | null) {
  if (!actor.roles.includes('admin') && !actor.roles.includes('finance')) throw forbidden('Finance role required');
  const camp = await one<any>(db, 'select currency from campaigns where id=$1', [campaignId]);
  if (!camp) throw notFound('Campaign');
  await db.query(`insert into cause_ledger(campaign_id, kind, amount_minor, currency, note, receipt_url, actor_id, idempotency_key) values ($1,$2,$3,$4,$5,$6,$7,$8)`, [campaignId, kind, amountMinor, camp.currency, note, receiptUrl ?? null, actor.userId, `${kind}:${campaignId}:${randomCode(6)}`]);
  await audit(db, { actorId: actor.userId, actorRole: 'finance', action: `cause.${kind}`, entityType: 'campaign', entityId: campaignId, reason: note, after: { amountMinor, receiptUrl } });
}

export async function setFulfillment(db: Db, actor: Actor, fulfillmentId: string, status: 'issued' | 'expired' | 'failed', reason: string) {
  if (!actor.roles.includes('admin')) throw forbidden();
  const f = await one<any>(db, 'select * from fulfillments where id=$1', [fulfillmentId]);
  if (!f) throw notFound('Fulfillment');
  const { assertTransition, fulfillmentTransitions } = await import('@milecrew/core');
  assertTransition('fulfillment', fulfillmentTransitions, f.status, status);
  await db.query(`update fulfillments set status=$2, failure_reason=case when $2='failed' then $3 else failure_reason end, issued_at=case when $2='issued' then now() else issued_at end where id=$1`, [fulfillmentId, status, reason]);
  await audit(db, { actorId: actor.userId, actorRole: 'admin', action: `fulfillment.${status}`, entityType: 'fulfillment', entityId: fulfillmentId, reason, before: { status: f.status }, after: { status } });
}

/** First-party attribution: record a landing touch from a tracking link (30-day scope). */
export async function recordTouch(db: Db, anonId: string, code: string, path: string, userId?: string | null) {
  const link = await one<any>(db, 'select code, challenge_id from tracking_links where code=$1', [code]);
  if (!link) return null;
  await db.query(`insert into attribution_touches(anon_id, user_id, code, landing_path, expires_at) values ($1,$2,$3,$4, now() + interval '30 days')`, [anonId, userId ?? null, code, path.slice(0, 200)]);
  await track(db, { name: 'landing_view', anonId, userId: userId ?? null, challengeId: link.challenge_id, attributionCode: code, dedupeKey: `landing:${anonId}:${code}:${new Date().toISOString().slice(0, 13)}` });
  return link;
}

export async function createTrackingLink(db: Db, actor: Actor, hostId: string, challengeId: string | null, channel: string, label: string) {
  if (!actor.roles.includes('admin') && !actor.hostIds.includes(hostId)) throw forbidden();
  const code = `${channel.slice(0, 2)}-${randomCode(6)}`;
  await db.query('insert into tracking_links(code, host_id, challenge_id, channel, label) values ($1,$2,$3,$4,$5)', [code, hostId, challengeId, channel, label.slice(0, 80)]);
  return { code };
}

export async function recordJob(db: Db, job: string, fn: () => Promise<unknown>) {
  const run = await one<any>(db, `insert into job_runs(job, status) values ($1,'running') returning id`, [job]);
  try {
    const detail = await fn();
    await db.query(`update job_runs set status='ok', detail=$2, finished_at=now() where id=$1`, [run.id, JSON.stringify(detail ?? {})]);
    return detail;
  } catch (e) {
    await db.query(`update job_runs set status='failed', error=$2, finished_at=now() where id=$1`, [run.id, String((e as Error).stack ?? e).slice(0, 2000)]);
    throw e;
  }
}
