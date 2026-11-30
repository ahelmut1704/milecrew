import { joinSchema, formatGoal, formatInstant, zoneShortName } from '@milecrew/core';
import { type Actor, type Db, many, one } from '../db/pool';
import { AppError, notFound } from '../errors';
import { checkInvite } from './challenges';
import { track } from './events';
import { decideForUser } from './markets';
import { enqueue } from './notifications';

/**
 * Join a challenge. Server-side checks: visibility/invite, entry window, accepted rule version, goal validity,
 * market eligibility (free / paid / reward), overlapping paid entries. Idempotent per (challenge, user).
 */
export async function join(db: Db, actor: Actor, input: unknown, ctx: { anonId?: string | null; now?: Date } = {}) {
  const j = joinSchema.parse(input);
  const now = ctx.now ?? new Date();
  const c = await one<any>(db, 'select * from challenges where id=$1 for share', [j.challengeId]);
  if (!c) throw notFound('Challenge');

  const existing = await one<any>(db, 'select * from enrollments where challenge_id=$1 and user_id=$2', [c.id, actor.userId]);
  if (existing && existing.status !== 'cancelled') return { enrollment: existing, created: false };
  if (existing) throw new AppError('conflict', 'This entry was cancelled');

  if (!['published', 'active'].includes(c.status)) throw new AppError('closed', 'This challenge is not open for entry');
  if (now >= c.enroll_until) throw new AppError('closed', 'Entry to this challenge is closed');
  if (c.enroll_opens_at && now < c.enroll_opens_at) throw new AppError('closed', 'Entry hasn’t opened yet');

  // Private access: invite for this challenge, existing crew membership, or host/admin
  let inviteId: string | null = null;
  if (j.inviteCode) {
    const chk = await checkInvite(db, j.inviteCode);
    if (!chk.ok) throw new AppError('invalid', `Invite ${chk.reason.replace('_', ' ')}`);
    if (chk.invite.challenge_id !== c.id) throw new AppError('invalid', 'Invite is for a different challenge');
    inviteId = chk.invite.id;
  }
  if (c.visibility === 'private' && !inviteId) {
    const crew = await one(db, 'select 1 from crew_memberships where crew_id=$1 and user_id=$2', [c.crew_id, actor.userId]);
    if (!crew && !actor.roles.includes('admin') && !actor.hostIds.includes(c.host_id)) throw notFound('Challenge');
  }

  const rule = await one<any>(db, 'select id, version from rule_versions where challenge_id=$1 order by version desc limit 1', [c.id]);
  if (!rule) throw new AppError('closed', 'Rules not published');
  if (rule.version !== j.acceptedRuleVersion) throw new AppError('conflict', `Rules were updated to version ${rule.version}. Please review them again.`, { currentVersion: rule.version });

  let goalM: number;
  let goalOptionId: string | null = null;
  if (j.goalOptionId) {
    const g = await one<any>(db, 'select id, distance_m from challenge_goal_options where id=$1 and challenge_id=$2', [j.goalOptionId, c.id]);
    if (!g) throw new AppError('invalid', 'Unknown goal option');
    goalM = g.distance_m;
    goalOptionId = g.id;
  } else if (j.customGoalM && c.mode === 'free') {
    goalM = j.customGoalM;
  } else throw new AppError('invalid', 'Choose a goal');

  // Market eligibility (server-side; never inferred from locale or time zone)
  const free = await decideForUser(db, actor.userId, 'free_participation');
  if (!free.allowed) throw new AppError('unavailable_in_market', 'Challenges aren’t available in your country yet');
  let rewardEligible = false;
  let pool: any = null;
  if (c.mode === 'paid') {
    pool = await one<any>(db, 'select * from paid_pools where challenge_id=$1', [c.id]);
    const prof = await one<any>(db, 'select residence_country from profiles where user_id=$1', [actor.userId]);
    if (!prof?.residence_country) throw new AppError('invalid', 'Tell us the country you live in before entering a paid challenge', { needs: 'residence_country' });
    const d = await decideForUser(db, actor.userId, 'paid_entry', { currency: pool.currency });
    if (!d.allowed) throw new AppError('unavailable_in_market', 'Paid entry isn’t available in your country', { reason: d.reason });
    const overlap = await one(db, `select 1 from enrollments e join challenges o on o.id=e.challenge_id where e.user_id=$1 and o.mode='paid' and e.status in ('registered','active')
      and o.id <> $2 and o.start_at < $4 and o.end_at > $3`, [actor.userId, c.id, c.start_at, c.end_at]);
    if (overlap) throw new AppError('conflict', 'You already hold a paid entry in an overlapping challenge');
  } else if (c.mode === 'sponsor' || c.mode === 'cause') {
    const d = await decideForUser(db, actor.userId, c.mode === 'sponsor' ? 'sponsor_perk' : 'charity_campaign');
    rewardEligible = d.allowed;
  }

  // Attribution: explicit code, else the latest first-party touch for this user or device
  let attribution = j.attributionCode ?? null;
  if (attribution && !(await one(db, 'select 1 from tracking_links where code=$1', [attribution]))) attribution = null;
  if (!attribution) {
    const t = await one<any>(db, `select code from attribution_touches where (user_id=$1 or anon_id=$2) and expires_at > now() order by created_at desc limit 1`, [actor.userId, ctx.anonId ?? '']);
    attribution = t?.code ?? null;
  }

  const status = c.mode === 'paid' ? 'registered' : 'active';
  const e = await one<any>(db, `insert into enrollments(challenge_id, user_id, goal_m, goal_option_id, rule_version_id, status, market_code, invite_id, attribution_code, reward_eligible, joined_at)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) on conflict (challenge_id, user_id) do nothing returning *`,
  [c.id, actor.userId, goalM, goalOptionId, rule.id, status, free.market ?? 'ZZ', inviteId, attribution, rewardEligible, now]);
  if (!e) return { enrollment: await one<any>(db, 'select * from enrollments where challenge_id=$1 and user_id=$2', [c.id, actor.userId]), created: false };

  if (inviteId) {
    const upd = await db.query('update invites set uses = uses + 1 where id=$1 and (max_uses is null or uses < max_uses)', [inviteId]);
    if (!upd.rowCount) throw new AppError('invalid', 'Invite used up');
  }
  await db.query('insert into crew_memberships(crew_id, user_id) values ($1,$2) on conflict do nothing', [c.crew_id, actor.userId]);
  await db.query(`insert into consent_records(user_id, kind, version, granted, source) values ($1,'challenge_rules',$2,true,'join')`, [actor.userId, `${c.id}@${rule.version}`]);

  // Sponsor reward reserved at join (quantity-limited, oversubscription prevented by unique slot + row lock)
  if (c.mode === 'sponsor' && rewardEligible) {
    const camp = await one<any>(db, 'select * from campaigns where challenge_id=$1 for update', [c.id]);
    if (camp?.allocation === 'reserved_at_join') await reserveSlot(db, camp, e.id, 'reserved');
  }

  await track(db, { name: 'challenge_join', userId: actor.userId, anonId: ctx.anonId, challengeId: c.id, attributionCode: attribution, marketCode: free.market, dedupeKey: `join:${e.id}`, props: { mode: c.mode, goal_m: goalM } });
  if (inviteId) await track(db, { name: 'invite_join', userId: actor.userId, challengeId: c.id, dedupeKey: `invite_join:${e.id}` });
  const prior = await one(db, `select 1 from enrollments p where p.user_id=$1 and p.challenge_id <> $2 and exists (select 1 from challenge_credits cc join activities a on a.id=cc.activity_id where cc.enrollment_id=p.id and cc.status='approved' and a.status='accepted')`, [actor.userId, c.id]);
  if (prior) await track(db, { name: 'next_challenge_join', userId: actor.userId, challengeId: c.id, dedupeKey: `next_join:${e.id}` });

  const prof = await one<any>(db, 'select locale, units, time_zone from profiles where user_id=$1', [actor.userId]);
  const loc = prof?.locale ?? 'en';
  await enqueue(db, {
    userId: actor.userId, template: 'join_confirmed', kind: 'transactional', dedupeKey: `join_confirmed:${e.id}`, link: `/c/${c.slug}`,
    vars: { challenge: c.title, goal: formatGoal(goalM, prof?.units ?? 'km', loc), start: formatInstant(c.start_at, prof?.time_zone ?? 'UTC', loc), end: formatInstant(c.end_at, prof?.time_zone ?? 'UTC', loc), zone: zoneShortName(c.end_at, prof?.time_zone ?? 'UTC', loc) },
  });
  if (c.start_at > now) {
    await enqueue(db, { userId: actor.userId, template: 'challenge_starting', kind: 'reminder', dedupeKey: `starting:${e.id}`, scheduledFor: c.start_at, link: `/c/${c.slug}`, vars: { challenge: c.title, start: formatInstant(c.start_at, prof?.time_zone ?? 'UTC', loc, { withZone: true }), goal: formatGoal(goalM, prof?.units ?? 'km', loc) } });
  }
  return { enrollment: e, created: true, needsPayment: c.mode === 'paid' };
}

export async function reserveSlot(db: Db, camp: any, enrollmentId: string, status: 'reserved' | 'earned') {
  const used = await one<{ n: number }>(db, `select coalesce(max(slot),0)::int n from reward_entitlements where campaign_id=$1`, [camp.id]);
  const slot = camp.quantity != null ? used!.n + 1 : null;
  if (camp.quantity != null && slot! > camp.quantity) return null;
  return one<any>(db, `insert into reward_entitlements(campaign_id, enrollment_id, slot, status) values ($1,$2,$3,$4) on conflict (enrollment_id) do nothing returning *`, [camp.id, enrollmentId, slot, status]);
}

/** Runner's home: the active/most relevant enrollments, with progress, ordered by urgency. */
export async function myEnrollments(db: Db, actor: Actor) {
  return many<any>(db, `select e.id, e.status, e.goal_m, e.joined_at, e.goal_reached_at, e.reward_eligible, c.id challenge_id, c.slug, c.title, c.mode, c.status c_status, c.start_at, c.end_at, c.grace_minutes, c.host_time_zone, c.series_key,
      h.name host_name,
      coalesce((select sum(credited_m) from challenge_credits cc where cc.enrollment_id=e.id and cc.status='approved'),0)::int approved_m,
      coalesce((select sum(credited_m) from challenge_credits cc where cc.enrollment_id=e.id and cc.status='provisional'),0)::int pending_m,
      (select count(*)::int from enrollments x where x.challenge_id=c.id and x.status in ('active','completed','missed')) crew_total,
      (select count(*)::int from enrollments x where x.challenge_id=c.id and (x.status='completed' or x.goal_reached_at is not null)) crew_done,
      (select status from payment_intents p where p.enrollment_id=e.id) payment_status
    from enrollments e join challenges c on c.id=e.challenge_id join host_profiles h on h.id=c.host_id
    where e.user_id=$1 order by case when c.status in ('active','published') then 0 when c.status='review' then 1 else 2 end, c.end_at desc`, [actor.userId]);
}
