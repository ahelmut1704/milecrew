import { type Db, many, one } from '../db/pool';
import { SMALL_GROUP } from './views';

/**
 * Founder dashboard metrics. Unique runners for retention; paid entry counts labelled separately.
 * Internal (staff/demo/test) users and test challenges are excluded via product_events.is_internal and joins.
 */
export async function founderMetrics(db: Db, opts: { includeInternal?: boolean } = {}) {
  const inc = !!opts.includeInternal;
  const q = (name: string) => one<{ n: number }>(db, `select count(distinct user_id)::int n from product_events where name=$1 and ($2 or not is_internal)`, [name, inc]);
  const [signups, joiners, activated, finished, shares, invites, inviteJoins] = await Promise.all([q('signup'), q('challenge_join'), q('first_accepted_run'), q('challenge_finished'), q('share_export'), q('invite_sent'), q('invite_join')]);
  const joins = await one<{ n: number }>(db, `select count(*)::int n from product_events where name='challenge_join' and ($1 or not is_internal)`, [inc]);
  const ttfr = await one<{ h: number }>(db, `select percentile_cont(0.5) within group (order by extract(epoch from a.occurred_at - j.occurred_at)/3600) h
    from product_events a join lateral (select min(occurred_at) occurred_at from product_events j where j.user_id=a.user_id and j.name='challenge_join') j on true where a.name='first_accepted_run' and ($1 or not a.is_internal)`, [inc]);
  const second = await secondChallenge(db, inc);
  const review = await one<any>(db, `select count(*) filter (where status='rejected')::int rejected, count(*)::int total from activities a join users u on u.id=a.user_id where ($1 or not (u.is_staff or u.is_demo or u.is_test))`, [inc]);
  const appeals = await one<any>(db, `select count(*)::int opened, count(*) filter (where status='upheld')::int overturned, count(*) filter (where status='denied')::int denied from appeals`);
  const completion = await one<any>(db, `select count(*) filter (where e.status='completed')::int completed, count(*) filter (where e.status in ('completed','missed'))::int decided,
      percentile_cont(0.5) within group (order by least(1.0, coalesce((select sum(credited_m) from challenge_credits cc where cc.enrollment_id=e.id and cc.status='approved'),0)::float / e.goal_m)) median_progress
    from enrollments e join users u on u.id=e.user_id join challenges c on c.id=e.challenge_id where e.status in ('completed','missed') and ($1 or not (u.is_staff or u.is_demo or u.is_test or c.is_test))`, [inc]);
  const dataGaps = await one<any>(db, `select count(*) filter (where name='offline_sync_failed')::int sync_failed, count(*) filter (where name='offline_sync_succeeded')::int sync_ok, count(*) filter (where name='duplicate_detected')::int duplicates from product_events`);
  const paid = await one<any>(db, `select count(*)::int entries, coalesce(sum(amount_minor),0)::bigint gross from payment_intents where status in ('captured','refunded')`);
  const fin = await many<any>(db, `select lt.kind, le.currency, sum(-le.amount_minor)::bigint amount from ledger_entries le join ledger_transactions lt on lt.id=le.txn_id
    where (lt.kind in ('fee','bonus','payout','refund') and le.amount_minor < 0) group by lt.kind, le.currency`);
  const membership = await many<any>(db, `select name, count(distinct user_id)::int n from product_events where name like 'membership_%' group by name`);
  const targets = { qualifiedSignups: 100, activated: 40, secondChallengeRate: 0.35, repeatHosts: 2 };
  return {
    targets,
    signups: signups!.n, uniqueJoiners: joiners!.n, joins: joins!.n, activated: activated!.n, finishedRunners: finished!.n,
    medianHoursToFirstRun: ttfr?.h ?? null, ...second,
    completion: { completed: completion.completed, decided: completion.decided, rate: completion.decided ? completion.completed / completion.decided : null, medianProgress: completion.median_progress },
    review: { rejected: review.rejected, total: review.total, rejectionRate: review.total ? review.rejected / review.total : null, appealsOpened: appeals.opened, overturned: appeals.overturned, denied: appeals.denied },
    sharing: { shareExporters: shares!.n, inviteSenders: invites!.n, inviteJoiners: inviteJoins!.n },
    dataGaps,
    paidEntries: { entriesNotPeople: paid.entries, grossMinor: Number(paid.gross) }, financialFlows: fin, membership,
  };
}

/** Second-challenge participation: accepted run credited to a distinct later challenge within 14 days of activation. */
async function secondChallenge(db: Db, inc: boolean) {
  const r = await one<any>(db, `with act as (
      select user_id, min(occurred_at) at, (array_agg(challenge_id order by occurred_at))[1] first_challenge from product_events where name='first_accepted_run' and ($1 or not is_internal) group by user_id
    ), second as (
      select distinct act.user_id from act join enrollments e on e.user_id=act.user_id and e.challenge_id <> act.first_challenge
      join challenge_credits cc on cc.enrollment_id=e.id and cc.status='approved' and cc.credited_m > 0
      join activities a on a.id=cc.activity_id and a.status='accepted' and a.started_at <= act.at + interval '14 days' and a.started_at > act.at
    ) select (select count(*)::int from act) activated, (select count(*)::int from second) returned`, [inc]);
  return { secondChallengeRunners: r.returned as number, secondChallengeRate: r.activated ? r.returned / r.activated : null };
}

/** Creator / campaign funnel: landing → signup → join → first accepted run → finish → share → next challenge. */
export async function creatorFunnel(db: Db, opts: { includeInternal?: boolean } = {}) {
  const rows = await many<any>(db, `select tl.code, tl.channel, tl.label, h.name host,
      count(distinct pe.anon_id) filter (where pe.name='landing_view') landings,
      count(distinct pe.user_id) filter (where pe.name='signup') signups,
      count(distinct pe.user_id) filter (where pe.name='challenge_join') joiners,
      count(distinct pe.user_id) filter (where pe.name='first_accepted_run') activated,
      count(distinct pe.user_id) filter (where pe.name='challenge_finished') finished,
      count(distinct pe.user_id) filter (where pe.name='share_export') sharers,
      count(distinct pe.user_id) filter (where pe.name='next_challenge_join') returning_runners
    from tracking_links tl left join host_profiles h on h.id=tl.host_id left join product_events pe on pe.attribution_code=tl.code and ($1 or not pe.is_internal)
    group by tl.code, tl.channel, tl.label, h.name order by returning_runners desc, activated desc`, [!!opts.includeInternal]);
  return rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v])));
}

/** Aggregate host / sponsor report with small-group protection. No identities, routes, payments or health data. */
export async function hostReport(db: Db, challengeId: string) {
  const r = await one<any>(db, `select count(*)::int joined,
      count(*) filter (where exists (select 1 from challenge_credits cc where cc.enrollment_id=e.id and cc.status='approved' and cc.credited_m>0))::int first_runs,
      count(*) filter (where e.status='completed' or e.goal_reached_at is not null)::int completed,
      (select count(*)::int from fulfillments f join reward_entitlements re on re.id=f.entitlement_id where re.enrollment_id in (select id from enrollments where challenge_id=$1) and f.status='claimed') claims
    from enrollments e where e.challenge_id=$1 and e.status <> 'cancelled'`, [challengeId]);
  const mask = (n: number) => (n > 0 && n < SMALL_GROUP ? `<${SMALL_GROUP}` : n);
  return { joined: mask(r.joined), firstRuns: mask(r.first_runs), completed: mask(r.completed), claims: mask(r.claims), note: `Counts between 1 and ${SMALL_GROUP - 1} are hidden to protect small groups.` };
}
