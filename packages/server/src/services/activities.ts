import { activitySubmitSchema, appealSchema, assertTransition, activityTransitions, computeCredit, detectAnomalies, formatDistance, initialReviewStatus, isLikelyDuplicate, isVerifiedSource, pointsToSegments, type ActivityStatus, type Segment } from '@milecrew/core';
import { type Actor, type Db, many, one } from '../db/pool';
import { AppError, notFound } from '../errors';
import { env } from '../env';
import { track } from './events';
import { enqueue } from './notifications';
import { rateLimit } from './util';
import { reserveSlot } from './enrollments';

/**
 * Submit an activity. Idempotent on (user, clientId): a retried upload returns the original and never double-counts.
 * Duplicate runs from different submissions/sources are detected by time overlap and rejected (appealable).
 */
export async function submitActivity(db: Db, actor: Actor, input: unknown, opts: { now?: Date } = {}) {
  const a = activitySubmitSchema.parse(input);
  const now = opts.now ?? new Date();
  const prior = await one<any>(db, 'select * from activities where user_id=$1 and client_id=$2', [actor.userId, a.clientId]);
  if (prior) return { activity: publicActivity(prior), idempotentReplay: true };
  await rateLimit(db, `activity:${actor.userId}`, 30, 3600);
  if (a.source === 'staff_seed' || a.source === 'simulated') {
    if (!actor.roles.includes('admin') && env.isProduction) throw new AppError('forbidden', 'Not allowed');
  }

  const startedAt = new Date(a.startedAt).getTime();
  const endedAt = new Date(a.endedAt).getTime();
  let segments: Segment[] | null = null;
  let distanceM = a.distanceM;
  let movingS = a.movingS;
  if (a.source === 'gps_app' && a.points?.length) {
    const s = pointsToSegments(a.points);
    segments = s.segments.map((x) => ({ t0: x.t0, t1: x.t1, m: Math.round(x.m * 10) / 10 }));
    distanceM = s.distanceM; // server recomputes from points; client value is kept in device_meta
    movingS = s.movingS;
  }
  const flags = detectAnomalies({ source: a.source, startedAt, endedAt, distanceM, movingS, segments, submittedAt: now.getTime() }, now.getTime());

  // Duplicate detection against this runner's other non-rejected activities
  const overlapping = await many<any>(db, `select id, started_at, ended_at, source from activities where user_id=$1 and status <> 'rejected' and duplicate_of is null and started_at < $3 and ended_at > $2`, [actor.userId, new Date(startedAt), new Date(endedAt)]);
  const dup = overlapping.find((o) => isLikelyDuplicate({ startedAt, endedAt }, { startedAt: o.started_at.getTime(), endedAt: o.ended_at.getTime() }));

  const status: ActivityStatus = dup ? 'rejected' : initialReviewStatus({ source: a.source, startedAt, endedAt, distanceM, movingS, segments, submittedAt: now.getTime() }, flags);
  const reason = dup ? 'duplicate' : flags.length ? 'flagged_for_review' : null;
  const row = await one<any>(db, `insert into activities(user_id, client_id, source, started_at, ended_at, elapsed_s, moving_s, reported_distance_m, status, status_reason, anomaly_flags, duplicate_of, recorded_offline, device_meta, segments, note, submitted_at)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) on conflict (user_id, client_id) do nothing returning *`, [
    actor.userId, a.clientId, a.source, new Date(startedAt), new Date(endedAt), a.elapsedS, movingS, distanceM, status, reason, JSON.stringify(flags), dup?.id ?? null,
    a.recordedOffline, JSON.stringify({ ...(a.device ?? {}), clientDistanceM: a.distanceM }), segments ? JSON.stringify(segments) : null, a.note ?? null, now,
  ]);
  if (!row) return { activity: publicActivity(await one<any>(db, 'select * from activities where user_id=$1 and client_id=$2', [actor.userId, a.clientId])), idempotentReplay: true };
  if (a.points?.length) {
    await db.query(`select store_activity_trace($1, $2::jsonb, $3)`, [row.id, JSON.stringify(a.points), env.traceRetentionDays]);
  }
  await db.query(`insert into review_decisions(activity_id, decision, reason_code, automated) select $1, 'accept', 'auto_accept', true where $2`, [row.id, status === 'accepted']);
  if (dup) {
    await db.query(`insert into review_decisions(activity_id, decision, reason_code, note, automated) values ($1,'reject','duplicate',$2,true)`, [row.id, `Overlaps activity ${dup.id}`]);
    await track(db, { name: 'duplicate_detected', userId: actor.userId, dedupeKey: `dup:${row.id}`, props: { source: a.source } });
  }
  await track(db, { name: 'run_submitted', userId: actor.userId, dedupeKey: `submitted:${row.id}`, props: { source: a.source } });
  if (a.recordedOffline) await track(db, { name: 'offline_sync_succeeded', userId: actor.userId, dedupeKey: `offline_ok:${row.id}` });
  if (status === 'accepted') await track(db, { name: 'run_accepted', userId: actor.userId, dedupeKey: `accepted:${row.id}`, props: { source: a.source } });
  if (status === 'rejected') await track(db, { name: 'run_rejected', userId: actor.userId, dedupeKey: `rejected:${row.id}`, props: { reason: reason ?? 'unknown' } });

  const credits = await recomputeCredits(db, row.id, now);
  return { activity: publicActivity(row), credits, idempotentReplay: false };
}

/**
 * (Re)compute this activity's credit for each of the runner's enrollments in open challenges.
 * accepted → approved credit; pending_review → provisional; rejected → void. Finalized challenges are not touched
 * here (post-finalization corrections go through settlement adjustments).
 */
export async function recomputeCredits(db: Db, activityId: string, now = new Date()) {
  const act = await one<any>(db, 'select * from activities where id=$1', [activityId]);
  if (!act) throw notFound('Activity');
  const ens = await many<any>(db, `select e.*, c.start_at, c.end_at, c.grace_minutes, c.accepted_sources, c.mode, c.title, c.slug, c.status c_status from enrollments e join challenges c on c.id=e.challenge_id
    where e.user_id=$1 and e.status in ('active','completed') and c.status in ('published','active','review') and c.start_at < $3 and c.end_at > $2`, [act.user_id, act.started_at, act.ended_at]);
  const out: { enrollmentId: string; creditedM: number; status: string; reasons: string[] }[] = [];
  for (const e of ens) {
    const financial = e.mode === 'paid' || e.mode === 'sponsor';
    const r = computeCredit(
      { source: act.source, startedAt: act.started_at.getTime(), endedAt: act.ended_at.getTime(), distanceM: act.reported_distance_m, movingS: act.moving_s, segments: act.segments, submittedAt: act.submitted_at.getTime() },
      { windowStart: e.start_at.getTime(), windowEnd: e.end_at.getTime(), joinedAt: e.joined_at.getTime(), acceptedSources: e.accepted_sources, graceMinutes: e.grace_minutes, financial },
    );
    const status = act.status === 'accepted' ? 'approved' : act.status === 'rejected' ? 'void' : 'provisional';
    if (r.creditedM === 0 && status !== 'void') {
      await db.query(`delete from challenge_credits where enrollment_id=$1 and activity_id=$2`, [e.id, act.id]);
      out.push({ enrollmentId: e.id, creditedM: 0, status: 'none', reasons: r.reasons });
      continue;
    }
    await db.query(`insert into challenge_credits(enrollment_id, activity_id, credited_m, reasons, status) values ($1,$2,$3,$4,$5)
      on conflict (enrollment_id, activity_id) do update set credited_m=excluded.credited_m, reasons=excluded.reasons, status=excluded.status, computed_at=now()`, [e.id, act.id, r.creditedM, r.reasons, status]);
    out.push({ enrollmentId: e.id, creditedM: r.creditedM, status, reasons: r.reasons });

    // Goal reached with approved credits?
    const tot = await one<{ s: number }>(db, `select coalesce(sum(credited_m),0)::int s from challenge_credits where enrollment_id=$1 and status='approved'`, [e.id]);
    if (tot!.s >= e.goal_m && !e.goal_reached_at) {
      await db.query('update enrollments set goal_reached_at=$2 where id=$1 and goal_reached_at is null', [e.id, now]);
      await track(db, { name: 'goal_cleared', userId: act.user_id, challengeId: e.challenge_id, dedupeKey: `goal:${e.id}` });
      if (e.mode === 'sponsor' && e.reward_eligible && isVerifiedSource(act.source)) {
        const camp = await one<any>(db, 'select * from campaigns where challenge_id=$1 for update', [e.challenge_id]);
        if (camp?.allocation === 'first_finishers') await reserveSlot(db, camp, e.id, 'reserved');
      }
    } else if (tot!.s < e.goal_m && e.goal_reached_at) {
      await db.query('update enrollments set goal_reached_at=null where id=$1', [e.id]); // a reversal dropped them below goal
      await db.query(`update reward_entitlements set status='void', updated_at=now() where enrollment_id=$1 and status='reserved' and campaign_id in (select id from campaigns where allocation='first_finishers')`, [e.id]);
    }
    if (status === 'approved' && r.creditedM > 0) {
      const first = await track(db, { name: 'first_accepted_run', userId: act.user_id, challengeId: e.challenge_id, dedupeKey: `activation:${act.user_id}` });
      void first;
      const prof = await one<any>(db, 'select locale, units from profiles where user_id=$1', [act.user_id]);
      await enqueue(db, { userId: act.user_id, template: 'first_run_accepted', kind: 'transactional', dedupeKey: `first_run:${e.id}`, link: `/c/${e.slug}`, vars: { challenge: e.title, distance: formatDistance(r.creditedM, prof?.units ?? 'km', prof?.locale ?? 'en') } });
    }
  }
  return out;
}

/** Runner-facing activity shape. Never includes traces or coordinates. */
export function publicActivity(r: any) {
  return {
    id: r.id, clientId: r.client_id, source: r.source, startedAt: r.started_at.toISOString(), endedAt: r.ended_at.toISOString(), elapsedS: r.elapsed_s, movingS: r.moving_s,
    distanceM: r.reported_distance_m, status: r.status, statusReason: r.status_reason, flags: (r.anomaly_flags ?? []).map((f: any) => ({ code: f.code, detail: f.detail })), recordedOffline: r.recorded_offline, submittedAt: r.submitted_at.toISOString(),
  };
}

export async function myActivities(db: Db, actor: Actor) {
  const rows = await many<any>(db, `select a.*, (select json_agg(json_build_object('challenge', c.title, 'slug', c.slug, 'creditedM', cc.credited_m, 'status', cc.status)) from challenge_credits cc join enrollments e on e.id=cc.enrollment_id join challenges c on c.id=e.challenge_id where cc.activity_id=a.id) credits,
    (select status from appeals ap where ap.activity_id=a.id order by created_at desc limit 1) appeal_status
    from activities a where a.user_id=$1 order by a.started_at desc limit 200`, [actor.userId]);
  return rows.map((r) => ({ ...publicActivity(r), credits: r.credits ?? [], appealStatus: r.appeal_status }));
}

export async function openAppeal(db: Db, actor: Actor, input: unknown) {
  const { activityId, message } = appealSchema.parse(input);
  const act = await one<any>(db, 'select * from activities where id=$1 and user_id=$2', [activityId, actor.userId]);
  if (!act) throw notFound('Activity');
  if (act.status !== 'rejected') throw new AppError('invalid', 'Only runs that did not count can be appealed');
  const r = await one<any>(db, `insert into appeals(activity_id, user_id, message) values ($1,$2,$3) on conflict (activity_id) where status='open' do nothing returning id`, [activityId, actor.userId, message]);
  if (!r) throw new AppError('conflict', 'An appeal is already open for this run');
  await track(db, { name: 'appeal_opened', userId: actor.userId, dedupeKey: `appeal:${r.id}` });
  return { appealId: r.id };
}

/** Reviewer decision; validated transition, audited, reflected in credits and on the runner's screens. */
export async function decideActivity(db: Db, actor: Actor, activityId: string, decision: 'accept' | 'reject', reasonCode: string, note?: string) {
  const act = await one<any>(db, 'select * from activities where id=$1 for update', [activityId]);
  if (!act) throw notFound('Activity');
  const to: ActivityStatus = decision === 'accept' ? 'accepted' : 'rejected';
  assertTransition('activity', activityTransitions, act.status, to);
  await db.query('update activities set status=$2, status_reason=$3 where id=$1', [activityId, to, reasonCode]);
  await db.query('insert into review_decisions(activity_id, decision, reason_code, note, actor_id) values ($1,$2,$3,$4,$5)', [activityId, decision, reasonCode, note ?? null, actor.userId]);
  const { audit } = await import('./util');
  await audit(db, { actorId: actor.userId, actorRole: 'reviewer', action: `activity.${decision}`, entityType: 'activity', entityId: activityId, reason: note?.trim() || reasonCode, before: { status: act.status }, after: { status: to } });
  await track(db, { name: decision === 'accept' ? 'run_accepted' : 'run_rejected', userId: act.user_id, dedupeKey: `${decision}:${activityId}:${Date.now()}`, props: { reason: reasonCode, source: act.source } });
  if (decision === 'reject') await enqueue(db, { userId: act.user_id, template: 'run_rejected', kind: 'transactional', dedupeKey: `rejected:${activityId}:${act.status}`, link: '/activity', vars: { reason: reasonText(reasonCode) } });
  const credits = await recomputeCredits(db, activityId);
  // Corrections after a challenge was finalized become auditable adjustments
  const { applyPostFinalizationCorrections } = await import('./finalize');
  const adjustments = await applyPostFinalizationCorrections(db, actor, activityId);
  return { status: to, credits, adjustments };
}

export const REJECT_REASONS: Record<string, string> = {
  duplicate: 'It overlaps a run you already submitted',
  vehicle_speed: 'Part of it looks like travel by vehicle',
  gps_unreliable: 'The GPS data was too unreliable to measure distance',
  not_a_run: 'The evidence doesn’t show a run',
  outside_window: 'It happened outside the challenge window',
  other: 'It doesn’t meet the challenge rules',
};
export const reasonText = (code: string) => REJECT_REASONS[code] ?? REJECT_REASONS.other;

export async function resolveAppeal(db: Db, actor: Actor, appealId: string, outcome: 'upheld' | 'denied', note: string) {
  const ap = await one<any>(db, `select * from appeals where id=$1 and status='open' for update`, [appealId]);
  if (!ap) throw notFound('Open appeal');
  await db.query('update appeals set status=$2, resolved_by=$3, resolution_note=$4, resolved_at=now() where id=$1', [appealId, outcome, actor.userId, note]);
  let result: unknown = null;
  if (outcome === 'upheld') {
    // An upheld duplicate appeal clears the duplicate link
    await db.query('update activities set duplicate_of=null where id=$1', [ap.activity_id]);
    result = await decideActivity(db, actor, ap.activity_id, 'accept', 'appeal_upheld', note);
  } else {
    const { audit } = await import('./util');
    await audit(db, { actorId: actor.userId, actorRole: 'reviewer', action: 'appeal.deny', entityType: 'appeal', entityId: appealId, reason: note });
  }
  await track(db, { name: 'appeal_resolved', userId: ap.user_id, dedupeKey: `appeal_resolved:${appealId}`, props: { reason: outcome } });
  return { outcome, result };
}

export async function reviewQueue(db: Db) {
  return many<any>(db, `select a.id, a.user_id, a.source, a.started_at, a.ended_at, a.reported_distance_m, a.moving_s, a.elapsed_s, a.status, a.status_reason, a.anomaly_flags, a.submitted_at, a.recorded_offline, a.duplicate_of,
      p.display_name, (select count(*)::int from evidence_files ef where ef.activity_id=a.id) evidence_count,
      ap.id appeal_id, ap.message appeal_message
    from activities a join profiles p on p.user_id=a.user_id left join appeals ap on ap.activity_id=a.id and ap.status='open'
    where a.status='pending_review' or ap.id is not null order by a.submitted_at limit 200`);
}
