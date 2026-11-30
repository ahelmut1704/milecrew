import { addDaysWall, assertTransition, challengeDraftSchema, challengeTransitions, formatGoal, formatMoney, resolveWallTime, type ChallengeStatus, type Resolution } from '@milecrew/core';
import { type Actor, type Db, many, one } from '../db/pool';
import { AppError, forbidden, notFound } from '../errors';
import { audit, randomCode, sha256, slugify } from './util';
import { enqueue } from './notifications';

export const REVIEW_WINDOW_HOURS = 48;

export type RuleParams = {
  mode: string;
  goalOptionsM: number[];
  customGoal: boolean;
  acceptedSources: string[];
  graceMinutes: number;
  lateEntry: boolean;
  boundaryPolicy: 'segments_or_require_inside';
  reviewWindowHours: number;
  pool?: { currency: string; entryMinor: number; feeBps: number; environment: 'sandbox' | 'live' } | null;
  campaign?: { allocation: string; quantity: number | null; reward: string; sponsor: string; beneficiary?: string | null; rateMinor?: number | null; capMinor?: number | null; currency?: string | null } | null;
};

/** Generate the human-readable published rules from parameters. The text and params are hashed and versioned. */
export function renderRules(c: { title: string; host_time_zone: string; start_local: string; end_local: string; start_at: Date; end_at: Date }, p: RuleParams): string {
  const goals = p.goalOptionsM.map((m) => `${formatGoal(m, 'km', 'en')} (${formatGoal(m, 'mi', 'en')})`).join(', ');
  const src = p.acceptedSources.map((s) => ({ gps_app: 'in-app GPS recording', manual: 'self-reported runs (labelled “Self-reported”)', evidence: 'evidence uploads (reviewed by staff)', simulated: 'simulated runs (test only)', staff_seed: 'demo data' } as Record<string, string>)[s] ?? s).join('; ');
  const lines = [
    `# ${c.title} — rules`,
    `**Window.** Starts ${c.start_local} and ends ${c.end_local} (${c.host_time_zone}); that is ${c.start_at.toISOString()} to ${c.end_at.toISOString()} UTC. The end is exclusive: movement at or after the end does not count.`,
    `**Goal.** ${p.mode === 'paid' ? 'One shared goal: ' : 'Choose one goal when you join: '}${goals}.${p.customGoal ? ' You may also set your own goal between 1 and 300 km.' : ''} Your goal is saved when you join and can’t be changed for this week. Finishing means reaching your goal with counted runs. There is no prize for running further or faster.`,
    `**What counts.** ${src}. Only movement after you join and inside the window counts.${p.lateEntry ? ' Late entry is allowed until the window ends; only runs after you join count.' : ' Entry closes when the window starts.'}`,
    `**Runs that cross the start or end.** For in-app GPS runs we count only the time-stamped portion inside the window. A run without split data (for example a self-reported run) must start and end inside the window to count.`,
    `**Upload grace.** You can submit runs recorded during the window for ${Math.round(p.graceMinutes / 60)} hours after it ends (for example after being offline). The grace period extends submission only, not running time.`,
    `**Review.** Unusual runs may be reviewed by a person. Pending runs show as “pending” and don’t count until approved. You can ask for another look at any rejected run. Reviews close ${p.reviewWindowHours} hours after the upload grace ends.`,
    `**Duplicates.** If two submissions describe the same run, only the first counts.`,
    `**Privacy.** Your crew sees your display name and progress percentage only. Routes are never shown to your crew, hosts, sponsors, or on share cards.`,
  ];
  if (p.pool) {
    const m = (x: number) => formatMoney(x, p.pool!.currency, 'en-US', { showCode: true });
    lines.push(
      `**Entry (${p.pool.environment === 'sandbox' ? 'TEST MONEY — sandbox only, no real money moves' : 'live'}).** Entry is ${m(p.pool.entryMinor)} per runner in ${p.pool.currency} only. Only verified in-app GPS runs count for this challenge.`,
      `**Outcome.** Clear the goal: your entry comes back plus an equal share of the bonus pool. Miss it (or be disqualified for breaking these rules): your entry is forfeited.`,
      `**Fee.** A service fee of ${(p.pool.feeBps / 100).toFixed(2)}% is taken from forfeited entries only — never from returned entries. Bonus pool = forfeited entries − fee, split equally among finishers and rounded down to the cent; leftover cents go one each to the runners who cleared the goal first.`,
      `**Edge cases.** Nobody finishes: every entry is refunded in full and no fee is charged. Everyone finishes: every entry is returned and no fee is charged. Challenge cancelled: full refund. Payment processing costs are paid by the platform and never deducted from payouts. If your entry payment fails or checkout expires you are not entered.`,
      `**Late reviews.** If a run is approved after settlement and changes your result to finished, the platform pays your entry plus the original per-finisher bonus. Other runners’ payouts are never reduced.`,
      `**Example.** 12 runners enter at $10.00 and six finish. Forfeits are $60.00. A 15% fee on forfeits is $9.00. The $51.00 bonus pool gives each finisher $8.50, so each finisher receives $18.50.`,
      `**One paid entry at a time.** You can’t hold paid entries in two challenges with overlapping windows.`,
    );
  }
  if (p.campaign) {
    const cc = p.campaign;
    if (p.mode === 'sponsor') {
      const alloc = cc.allocation === 'guaranteed' ? 'Every eligible finisher receives the reward.' : cc.allocation === 'reserved_at_join' ? `${cc.quantity} rewards are reserved for the first ${cc.quantity} eligible runners to join; others can still join without a reward.` : `The first ${cc.quantity} eligible runners to clear the goal with approved runs receive the reward.`;
      lines.push(`**Sponsor reward.** ${cc.sponsor} provides: ${cc.reward}. ${alloc} Rewards are available only where shown as available for your country. Only verified in-app GPS runs qualify. One reward per runner.`);
    } else if (p.mode === 'cause') {
      const m = (x: number) => formatMoney(x, cc.currency ?? 'USD', 'en-US', { showCode: true });
      lines.push(`**Cause.** ${cc.sponsor} commits ${m(cc.rateMinor ?? 0)} to ${cc.beneficiary} for every runner who clears their goal, up to ${m(cc.capMinor ?? 0)} in total. Runners don’t pay anything. We publish the confirmed amount and, when available, the beneficiary’s confirmation.`);
    }
  }
  lines.push(`**Cancellation.** We may cancel a challenge for safety, abuse or technical failure; we’ll tell you why.`);
  return lines.join('\n\n');
}

function resolutionNote(r: Resolution) {
  return r.kind === 'exact' ? null : { kind: r.kind, note: r.note, instant: r.instant.toISOString(), resolvedWall: r.kind === 'nonexistent' ? r.resolvedWall : undefined };
}

function canManageHost(actor: Actor, hostId: string) {
  return actor.roles.includes('admin') || actor.hostIds.includes(hostId);
}

/** Host or ops creates a draft. Times are resolved once, here; DST issues are surfaced before publication. */
export async function createDraft(db: Db, actor: Actor, input: unknown, extra: { campaign?: any; pool?: { currency: string; entryMinor: number; feeBps: number } } = {}) {
  const d = challengeDraftSchema.parse(input);
  if (!canManageHost(actor, d.hostId)) throw forbidden('You can only create challenges for your own host profile');
  const host = await one<{ id: string; slug: string }>(db, 'select id, slug from host_profiles where id=$1', [d.hostId]);
  if (!host) throw notFound('Host');
  let start: Resolution, end: Resolution;
  try {
    start = resolveWallTime(d.startLocal, d.timeZone);
    end = resolveWallTime(d.endLocal, d.timeZone);
  } catch (e) {
    throw new AppError('invalid', (e as Error).message);
  }
  if (end.instant <= start.instant) throw new AppError('invalid', 'End must be after start');
  if (d.mode === 'paid' && d.goalOptionsM.length !== 1) throw new AppError('invalid', 'Paid pools use exactly one shared goal');
  if (d.mode === 'paid' && !extra.pool) throw new AppError('invalid', 'Paid pool parameters required');
  if ((d.mode === 'paid' || d.mode === 'sponsor') && d.acceptedSources.some((s) => s !== 'gps_app')) throw new AppError('invalid', 'Financial modes accept verified GPS runs only');
  const crewName = `${d.title}`;
  const crew = await one<{ id: string }>(db, 'insert into crews(host_id, name, visibility) values ($1,$2,$3) returning id', [d.hostId, crewName, d.visibility]);
  const slug = `${slugify(d.title)}-${randomCode(5)}`;
  const c = await one<any>(db, `insert into challenges(slug, crew_id, host_id, series_key, title, brief, mode, visibility, host_time_zone, start_local, end_local, start_at, end_at, time_resolution, enroll_until, late_entry, grace_minutes, accepted_sources, is_test, created_by)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) returning *`, [
    slug, crew!.id, d.hostId, `${host.slug}:${slugify(d.title)}`, d.title, d.brief, d.mode, d.visibility, d.timeZone, d.startLocal, d.endLocal, start.instant, end.instant,
    JSON.stringify({ start: resolutionNote(start), end: resolutionNote(end) }), d.lateEntry ? end.instant : start.instant, d.lateEntry, d.graceMinutes, d.acceptedSources, d.isTest, actor.userId,
  ]);
  for (const [i, m] of d.goalOptionsM.entries()) await db.query('insert into challenge_goal_options(challenge_id, distance_m, sort) values ($1,$2,$3)', [c.id, m, i]);
  if (extra.pool) await db.query(`insert into paid_pools(challenge_id, currency, entry_minor, fee_bps) values ($1,$2,$3,$4)`, [c.id, extra.pool.currency, extra.pool.entryMinor, extra.pool.feeBps]);
  await audit(db, { actorId: actor.userId, actorRole: actor.roles[0], action: 'challenge.create_draft', entityType: 'challenge', entityId: c.id, reason: 'draft created', after: { slug, mode: d.mode, startAt: start.instant, endAt: end.instant } });
  return { challenge: c, timeResolution: { start: resolutionNote(start), end: resolutionNote(end) } };
}

export async function ruleParams(db: Db, challengeId: string): Promise<RuleParams> {
  const c = await one<any>(db, 'select * from challenges where id=$1', [challengeId]);
  if (!c) throw notFound('Challenge');
  const goals = (await many<{ distance_m: number }>(db, 'select distance_m from challenge_goal_options where challenge_id=$1 order by sort', [challengeId])).map((g) => g.distance_m);
  const pool = await one<any>(db, 'select currency, entry_minor, fee_bps, environment from paid_pools where challenge_id=$1', [challengeId]);
  const camp = await one<any>(db, `select c.*, s.name sponsor_name, b.name beneficiary_name from campaigns c join organizations s on s.id=c.sponsor_id left join organizations b on b.id=c.beneficiary_id where c.challenge_id=$1`, [challengeId]);
  return {
    mode: c.mode, goalOptionsM: goals, customGoal: c.mode === 'free', acceptedSources: c.accepted_sources, graceMinutes: c.grace_minutes, lateEntry: c.late_entry,
    boundaryPolicy: 'segments_or_require_inside', reviewWindowHours: REVIEW_WINDOW_HOURS,
    pool: pool ? { currency: pool.currency, entryMinor: pool.entry_minor, feeBps: pool.fee_bps, environment: pool.environment } : null,
    campaign: camp ? { allocation: camp.allocation, quantity: camp.quantity, reward: camp.reward_description, sponsor: camp.sponsor_name, beneficiary: camp.beneficiary_name, rateMinor: camp.rate_minor, capMinor: camp.cap_minor, currency: camp.currency } : null,
  };
}

/** Publish a new rule version (snapshot). Existing enrollments keep the version they accepted. */
export async function publishRuleVersion(db: Db, challengeId: string, actorId: string | null) {
  const c = await one<any>(db, 'select * from challenges where id=$1', [challengeId]);
  const params = await ruleParams(db, challengeId);
  const body = renderRules(c, params);
  const hash = sha256(body + JSON.stringify(params));
  const latest = await one<{ version: number; content_hash: string }>(db, 'select version, content_hash from rule_versions where challenge_id=$1 order by version desc limit 1', [challengeId]);
  if (latest?.content_hash === hash) return latest.version;
  const version = (latest?.version ?? 0) + 1;
  await db.query('insert into rule_versions(challenge_id, version, body_md, params, content_hash, published_by) values ($1,$2,$3,$4,$5,$6)', [challengeId, version, body, JSON.stringify(params), hash, actorId]);
  return version;
}

export async function transitionChallenge(db: Db, challengeId: string, to: ChallengeStatus, meta: { actorId: string | null; actorRole?: string; reason: string }) {
  const c = await one<any>(db, 'select id, status from challenges where id=$1 for update', [challengeId]);
  if (!c) throw notFound('Challenge');
  if (c.status === to) return c;
  assertTransition('challenge', challengeTransitions, c.status, to);
  const extra = to === 'published' ? ', published_at=now()' : to === 'finalized' ? ', finalized_at=now()' : to === 'cancelled' ? ', cancelled_at=now(), cancel_reason=$3' : '';
  const params: unknown[] = [challengeId, to];
  if (to === 'cancelled') params.push(meta.reason);
  await db.query(`update challenges set status=$2${extra} where id=$1`, params);
  await audit(db, { actorId: meta.actorId, actorRole: meta.actorRole ?? 'system', action: `challenge.${to}`, entityType: 'challenge', entityId: challengeId, reason: meta.reason, before: { status: c.status }, after: { status: to } });
  return { ...c, status: to };
}

/** Publishing rights are explicit: ops (admin) or a host whose profile has can_publish. */
export async function publish(db: Db, actor: Actor, challengeId: string, reason: string) {
  const c = await one<any>(db, 'select c.*, h.can_publish from challenges c join host_profiles h on h.id=c.host_id where c.id=$1', [challengeId]);
  if (!c) throw notFound('Challenge');
  const isOps = actor.roles.includes('admin');
  if (!isOps && !(actor.hostIds.includes(c.host_id) && c.can_publish)) throw forbidden('Publishing requires ops approval for this host');
  if (c.start_at < new Date() && !c.late_entry) throw new AppError('invalid', 'Start is in the past and late entry is off');
  if (c.mode === 'sponsor' || c.mode === 'cause') {
    const camp = await one<any>(db, 'select status from campaigns where challenge_id=$1', [challengeId]);
    if (!camp || camp.status !== 'approved') throw new AppError('invalid', 'Campaign must be approved by ops before publishing');
  }
  await publishRuleVersion(db, challengeId, actor.userId);
  await transitionChallenge(db, challengeId, 'published', { actorId: actor.userId, actorRole: isOps ? 'admin' : 'host', reason });
  if (c.start_at <= new Date()) await transitionChallenge(db, challengeId, 'active', { actorId: null, reason: 'start reached at publish' });
  return { ok: true };
}

/** Cancel with reason; notify enrollees; refund paid entries (via payments service caller). */
export async function cancel(db: Db, actor: Actor, challengeId: string, reason: string) {
  if (!actor.roles.includes('admin')) throw forbidden('Only operations staff can cancel challenges');
  const c = await one<any>(db, 'select * from challenges where id=$1', [challengeId]);
  if (!c) throw notFound('Challenge');
  await transitionChallenge(db, challengeId, 'cancelled', { actorId: actor.userId, actorRole: 'admin', reason });
  const ens = await many<{ id: string; user_id: string }>(db, `update enrollments set status='cancelled', status_reason='challenge_cancelled' where challenge_id=$1 and status in ('registered','active') returning id, user_id`, [challengeId]);
  await db.query(`update reward_entitlements set status='void', updated_at=now() where enrollment_id = any($1::uuid[]) and status <> 'void'`, [ens.map((e) => e.id)]);
  for (const e of ens) await enqueue(db, { userId: e.user_id, template: 'challenge_cancelled', kind: 'transactional', dedupeKey: `cancelled:${e.id}`, vars: { challenge: c.title, reason }, link: `/c/${c.slug}` });
  return { cancelledEnrollments: ens.length, enrollmentIds: ens.map((e) => e.id) };
}

/** Schedule next week's edition at the same local wall times (DST re-resolved). */
export async function cloneNextWeek(db: Db, actor: Actor, challengeId: string) {
  const c = await one<any>(db, 'select * from challenges where id=$1', [challengeId]);
  if (!c) throw notFound('Challenge');
  if (!canManageHost(actor, c.host_id)) throw forbidden();
  const goals = (await many<{ distance_m: number }>(db, 'select distance_m from challenge_goal_options where challenge_id=$1 order by sort', [challengeId])).map((g) => g.distance_m);
  const pool = await one<any>(db, 'select * from paid_pools where challenge_id=$1', [challengeId]);
  const r = await createDraft(db, actor, {
    title: c.title, brief: c.brief, hostId: c.host_id, mode: c.mode, visibility: c.visibility, timeZone: c.host_time_zone,
    startLocal: addDaysWall(c.start_local, 7), endLocal: addDaysWall(c.end_local, 7), goalOptionsM: goals, lateEntry: c.late_entry,
    graceMinutes: c.grace_minutes, acceptedSources: c.accepted_sources, isTest: c.is_test,
  }, { pool: pool ? { currency: pool.currency, entryMinor: pool.entry_minor, feeBps: pool.fee_bps } : undefined });
  await db.query('update challenges set series_key=$2 where id=$1', [r.challenge.id, c.series_key]);
  // reuse the same crew so "your crew" carries over
  await db.query('update challenges set crew_id=$2 where id=$1', [r.challenge.id, c.crew_id]);
  return r;
}

export async function nextInSeries(db: Db, challengeId: string) {
  return one<any>(db, `select n.id, n.slug, n.title, n.start_at, n.mode from challenges c join challenges n on n.series_key=c.series_key and n.start_at > c.start_at and n.status in ('published','active')
    where c.id=$1 order by n.start_at limit 1`, [challengeId]);
}

/** Invite links: scoped to one challenge (and its crew). */
export async function createInvite(db: Db, actor: Actor, challengeId: string, opts: { maxUses?: number | null; expiresAt?: Date | null } = {}) {
  const c = await one<any>(db, 'select id, host_id, crew_id, end_at from challenges where id=$1', [challengeId]);
  if (!c) throw notFound('Challenge');
  const enrolled = await one(db, `select 1 from enrollments where challenge_id=$1 and user_id=$2 and status in ('registered','active','completed')`, [challengeId, actor.userId]);
  if (!canManageHost(actor, c.host_id) && !enrolled) throw forbidden('Only hosts and crew members can invite');
  const code = randomCode(10);
  await db.query('insert into invites(code, challenge_id, crew_id, created_by, max_uses, expires_at) values ($1,$2,$3,$4,$5,$6)', [code, challengeId, c.crew_id, actor.userId, opts.maxUses ?? null, opts.expiresAt ?? c.end_at]);
  return { code };
}

export async function revokeInvite(db: Db, actor: Actor, code: string, reason: string) {
  const inv = await one<any>(db, 'select i.*, c.host_id from invites i join challenges c on c.id=i.challenge_id where i.code=$1', [code]);
  if (!inv) throw notFound('Invite');
  if (!canManageHost(actor, inv.host_id)) throw forbidden();
  await db.query('update invites set revoked_at=now() where code=$1', [code]);
  await audit(db, { actorId: actor.userId, actorRole: 'host', action: 'invite.revoke', entityType: 'invite', entityId: inv.id, reason });
}

export type InviteCheck = { ok: true; invite: any } | { ok: false; reason: 'unknown' | 'revoked' | 'expired' | 'used_up' | 'challenge_closed' | 'challenge_cancelled'; challenge?: any };
export async function checkInvite(db: Db, code: string): Promise<InviteCheck> {
  const inv = await one<any>(db, `select i.*, c.status c_status, c.enroll_until, c.slug, c.title, c.series_key from invites i left join challenges c on c.id=i.challenge_id where i.code=$1`, [code]);
  if (!inv) return { ok: false, reason: 'unknown' };
  const challenge = { slug: inv.slug, title: inv.title, series_key: inv.series_key };
  if (inv.revoked_at) return { ok: false, reason: 'revoked', challenge };
  if (inv.c_status === 'cancelled') return { ok: false, reason: 'challenge_cancelled', challenge };
  if (inv.expires_at && inv.expires_at < new Date()) return { ok: false, reason: 'expired', challenge };
  if (inv.max_uses != null && inv.uses >= inv.max_uses) return { ok: false, reason: 'used_up', challenge };
  if (inv.enroll_until && inv.enroll_until <= new Date()) return { ok: false, reason: 'challenge_closed', challenge };
  return { ok: true, invite: inv };
}
