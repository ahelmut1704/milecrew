import { challengeView, type ChallengeView } from '@milecrew/core';
import { type Actor, type Db, many, one } from '../db/pool';
import { AppError, notFound } from '../errors';
import { checkInvite } from './challenges';

/**
 * Read models. Public views contain NO per-runner data and never any location data.
 * The crew list (display name + progress %) is only visible to people enrolled in the same challenge.
 */
export type PublicChallenge = {
  id: string; slug: string; title: string; brief: string; mode: string; visibility: string; status: string; isTest: boolean;
  host: { slug: string; name: string; kind: string; city: string | null; approvedBranding: boolean };
  timeZone: string; startLocal: string; endLocal: string; startAt: string; endAt: string; enrollUntil: string; enrollOpensAt: string | null;
  lateEntry: boolean; graceMinutes: number; acceptedSources: string[];
  goalOptions: { id: string; distanceM: number }[];
  rule: { version: number; bodyMd: string; publishedAt: string } | null;
  runnerCount: number; finishedCount: number;
  pool: { currency: string; entryMinor: number; feeBps: number; environment: string } | null;
  campaign: { kind: string; sponsor: string; beneficiary: string | null; reward: string; allocation: string; quantity: number | null; remaining: number | null; rateMinor: number | null; capMinor: number | null; currency: string | null; projectedMinor: number | null; confirmedMinor: number; sentMinor: number; beneficiaryConfirmed: boolean; receiptUrl: string | null; isTest: boolean } | null;
  next: { slug: string; title: string; startAt: string } | null;
  view: ChallengeView;
};

const SMALL_GROUP = 5; // aggregate counts below this are shown as "fewer than 5" to sponsors/hosts

export async function publicChallenge(db: Db, slugOrId: string, opts: { actor?: Actor | null; inviteCode?: string | null; now?: Date } = {}): Promise<PublicChallenge & { enrollment: any | null }> {
  const c = await one<any>(db, `select c.*, h.slug h_slug, h.name h_name, h.kind h_kind, h.city h_city, h.approved_branding from challenges c join host_profiles h on h.id=c.host_id where c.slug=$1 or c.id::text=$1`, [slugOrId]);
  if (!c || c.status === 'draft') {
    if (!(c && opts.actor && (opts.actor.roles.includes('admin') || opts.actor.hostIds.includes(c.host_id)))) throw notFound('Challenge');
  }
  const enrollment = opts.actor ? await one<any>(db, 'select * from enrollments where challenge_id=$1 and user_id=$2', [c.id, opts.actor.userId]) : null;
  if (c.visibility === 'private') {
    const isStaffOrHost = !!opts.actor && (opts.actor.roles.includes('admin') || opts.actor.hostIds.includes(c.host_id));
    const isCrew = !!opts.actor && !!(await one(db, 'select 1 from crew_memberships where crew_id=$1 and user_id=$2', [c.crew_id, opts.actor.userId]));
    let invited = false;
    if (opts.inviteCode) {
      const chk = await checkInvite(db, opts.inviteCode);
      invited = chk.ok && chk.invite.challenge_id === c.id;
    }
    if (!enrollment && !isStaffOrHost && !isCrew && !invited) throw notFound('Challenge');
  }
  const goals = await many<any>(db, 'select id, distance_m from challenge_goal_options where challenge_id=$1 order by sort', [c.id]);
  const rule = await one<any>(db, 'select version, body_md, published_at from rule_versions where challenge_id=$1 order by version desc limit 1', [c.id]);
  const counts = (await one<any>(db, `select count(*) filter (where status in ('registered','active','completed','missed'))::int runners, count(*) filter (where status='completed' or goal_reached_at is not null)::int finished from enrollments where challenge_id=$1`, [c.id]))!;
  const pool = await one<any>(db, 'select currency, entry_minor, fee_bps, environment from paid_pools where challenge_id=$1', [c.id]);
  const camp = await campaignSummary(db, c.id);
  const next = await one<any>(db, `select n.slug, n.title, n.start_at from challenges n where n.series_key=$1 and n.start_at > $2 and n.status in ('published','active') and n.visibility='public' order by n.start_at limit 1`, [c.series_key, c.start_at]);
  const progress = enrollment ? await enrollmentProgress(db, enrollment.id) : null;
  const now = opts.now ?? new Date();
  const view = challengeView({
    status: c.status, now: now.getTime(), startAt: c.start_at.getTime(), endAt: c.end_at.getTime(), enrollUntil: c.enroll_until.getTime(),
    enrollOpensAt: c.enroll_opens_at?.getTime() ?? null, graceMinutes: c.grace_minutes,
    enrollment: enrollment ? { status: enrollment.status, goalM: enrollment.goal_m, approvedM: progress!.approvedM, pendingM: progress!.pendingM } : null,
  });
  return {
    id: c.id, slug: c.slug, title: c.title, brief: c.brief, mode: c.mode, visibility: c.visibility, status: c.status, isTest: c.is_test,
    host: { slug: c.h_slug, name: c.h_name, kind: c.h_kind, city: c.h_city, approvedBranding: c.approved_branding },
    timeZone: c.host_time_zone, startLocal: c.start_local, endLocal: c.end_local, startAt: c.start_at.toISOString(), endAt: c.end_at.toISOString(),
    enrollUntil: c.enroll_until.toISOString(), enrollOpensAt: c.enroll_opens_at?.toISOString() ?? null, lateEntry: c.late_entry, graceMinutes: c.grace_minutes, acceptedSources: c.accepted_sources,
    goalOptions: goals.map((g) => ({ id: g.id, distanceM: g.distance_m })),
    rule: rule ? { version: rule.version, bodyMd: rule.body_md, publishedAt: rule.published_at.toISOString() } : null,
    runnerCount: counts.runners, finishedCount: counts.finished,
    pool: pool ? { currency: pool.currency, entryMinor: pool.entry_minor, feeBps: pool.fee_bps, environment: pool.environment } : null,
    campaign: camp,
    next: next ? { slug: next.slug, title: next.title, startAt: next.start_at.toISOString() } : null,
    view,
    enrollment: enrollment ? { id: enrollment.id, status: enrollment.status, goalM: enrollment.goal_m, joinedAt: enrollment.joined_at.toISOString(), rewardEligible: enrollment.reward_eligible, ...progress } : null,
  };
}

async function campaignSummary(db: Db, challengeId: string) {
  const c = await one<any>(db, `select c.*, s.name sponsor, b.name beneficiary from campaigns c join organizations s on s.id=c.sponsor_id left join organizations b on b.id=c.beneficiary_id where c.challenge_id=$1`, [challengeId]);
  if (!c) return null;
  const used = await one<{ n: number }>(db, `select count(*)::int n from reward_entitlements where campaign_id=$1 and status <> 'void'`, [c.id]);
  const finishers = await one<{ n: number }>(db, `select count(*)::int n from enrollments where challenge_id=$1 and (status='completed' or goal_reached_at is not null)`, [challengeId]);
  const led = await many<any>(db, `select kind, sum(amount_minor)::bigint s, max(receipt_url) receipt from cause_ledger where campaign_id=$1 group by kind`, [c.id]);
  const sum = (k: string) => Number(led.find((l) => l.kind === k)?.s ?? 0);
  return {
    kind: c.kind, sponsor: c.sponsor, beneficiary: c.beneficiary, reward: c.reward_description, allocation: c.allocation, quantity: c.quantity,
    remaining: c.quantity != null ? Math.max(0, c.quantity - used!.n) : null, rateMinor: c.rate_minor, capMinor: c.cap_minor, currency: c.currency,
    projectedMinor: c.kind === 'cause' ? Math.min(c.cap_minor ?? Infinity, (c.rate_minor ?? 0) * finishers!.n) : null,
    confirmedMinor: sum('obligation'), sentMinor: sum('sent'), beneficiaryConfirmed: sum('beneficiary_confirmed') > 0,
    receiptUrl: led.find((l) => l.kind === 'beneficiary_confirmed')?.receipt ?? null, isTest: c.is_test,
  };
}

/** Approved credits drive results; provisional (pending review) credits show separately. */
export async function enrollmentProgress(db: Db, enrollmentId: string) {
  const r = await one<any>(db, `select coalesce(sum(credited_m) filter (where status='approved'),0)::int approved, coalesce(sum(credited_m) filter (where status='provisional'),0)::int pending,
    count(*) filter (where status='approved' and credited_m>0)::int runs from challenge_credits where enrollment_id=$1`, [enrollmentId]);
  return { approvedM: r.approved as number, pendingM: r.pending as number, countedRuns: r.runs as number };
}

/** Crew list for an enrolled runner: display name, progress percentage, finished. No distances by default, no routes. */
export async function crewProgress(db: Db, actor: Actor, challengeId: string) {
  const mine = await one(db, `select 1 from enrollments where challenge_id=$1 and user_id=$2`, [challengeId, actor.userId]);
  const c = await one<any>(db, 'select host_id from challenges where id=$1', [challengeId]);
  if (!mine && !actor.roles.includes('admin') && !(c && actor.hostIds.includes(c.host_id))) throw new AppError('forbidden', 'Join to see your crew');
  const rows = await many<any>(db, `select e.id, e.user_id, e.goal_m, e.status, e.goal_reached_at, case when p.moderation_status='ok' then p.display_name else 'Runner' end as name,
      coalesce((select sum(credited_m) from challenge_credits cc where cc.enrollment_id=e.id and cc.status='approved'),0)::int approved
    from enrollments e join profiles p on p.user_id=e.user_id where e.challenge_id=$1 and e.status in ('active','completed','missed') order by e.goal_reached_at nulls last, e.joined_at`, [challengeId]);
  return rows.map((r) => ({ name: r.name, isMe: r.user_id === actor.userId, pct: Math.min(100, Math.floor((r.approved / r.goal_m) * 100)), finished: r.status === 'completed' || !!r.goal_reached_at }));
}

export async function listPublicChallenges(db: Db, opts: { includeTest?: boolean; now?: Date } = {}) {
  return many<any>(db, `select c.id, c.slug, c.title, c.brief, c.mode, c.status, c.start_at, c.end_at, c.host_time_zone, c.enroll_until, c.is_test,
      h.name host_name, h.slug host_slug, h.kind host_kind,
      (select array_agg(distance_m order by sort) from challenge_goal_options g where g.challenge_id=c.id) goals,
      (select count(*)::int from enrollments e where e.challenge_id=c.id and e.status in ('registered','active','completed','missed')) runners
    from challenges c join host_profiles h on h.id=c.host_id
    where c.visibility='public' and c.status in ('published','active') and c.enroll_until > coalesce($1, now()) and ($2 or not c.is_test)
    order by c.start_at`, [opts.now ?? null, !!opts.includeTest]);
}

export { SMALL_GROUP };
