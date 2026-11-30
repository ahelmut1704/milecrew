import { formatDistance, formatInstant } from '@milecrew/core';
import { many, one, tx, closePool } from '../db/pool';
import { advanceLifecycles, finalizeChallenge, processPayouts } from '../services/finalize';
import { dispatchDue, enqueue } from '../services/notifications';
import { expireStaleCheckouts } from '../services/payments';
import { renewalTick } from '../services/membership';

/**
 * One scheduler tick. Each step runs in its own transaction and is recorded in job_runs so failures are visible
 * in operations. Every step is idempotent, so overlapping ticks or retries are safe.
 */
export async function tick(now = new Date()) {
  const out: Record<string, unknown> = {};
  const step = async (name: string, fn: () => Promise<unknown>) => {
    const run = await tx('service', (db) => one<any>(db, `insert into job_runs(job, status) values ($1,'running') returning id`, [name]));
    try {
      out[name] = await fn();
      await tx('service', (db) => db.query(`update job_runs set status='ok', detail=$2, finished_at=now() where id=$1`, [run.id, JSON.stringify(out[name] ?? {})]));
    } catch (e) {
      out[name] = { error: (e as Error).message };
      await tx('service', (db) => db.query(`update job_runs set status='failed', error=$2, finished_at=now() where id=$1`, [run.id, String((e as Error).stack ?? e).slice(0, 2000)]));
    }
  };
  await step('lifecycle', () => tx('service', (db) => advanceLifecycles(db, now)));
  await step('finalize', async () => {
    const due = await tx('service', (db) => many<any>(db, `select id from challenges where status='review' and end_at + make_interval(mins => grace_minutes) <= $1`, [now]));
    const res = [];
    for (const c of due) res.push(await tx('service', (db) => finalizeChallenge(db, c.id, { now })));
    return { considered: due.length, results: res.map((r: any) => r.blocked ?? (r.finalized ? 'finalized' : 'noop')) };
  });
  await step('reminders', () => tx('service', (db) => queueProgressReminders(db, now)));
  await step('expire_checkouts', () => tx('service', (db) => expireStaleCheckouts(db)));
  await step('payouts', () => tx('service', (db) => processPayouts(db)));
  await step('memberships', () => tx('service', (db) => renewalTick(db, { now })));
  await step('dispatch', () => dispatchDue(100, now));
  return out;
}

/**
 * One useful reminder ~36h before the deadline, only to runners still short of their goal who haven't been
 * reminded and haven't run in the last 24h. Neutral copy; no streak pressure.
 */
export async function queueProgressReminders(db: any, now: Date) {
  const rows = await many<any>(db, `select e.id, e.user_id, e.goal_m, c.title, c.slug, c.end_at, p.units, p.locale, p.time_zone,
      coalesce((select sum(credited_m) from challenge_credits cc where cc.enrollment_id=e.id and cc.status in ('approved','provisional')),0)::int done
    from enrollments e join challenges c on c.id=e.challenge_id join profiles p on p.user_id=e.user_id
    where c.status='active' and e.status='active' and e.goal_reached_at is null and c.end_at between $1 + interval '24 hours' and $1 + interval '36 hours'
      and not exists (select 1 from activities a where a.user_id=e.user_id and a.ended_at > $1 - interval '24 hours')`, [now]);
  let n = 0;
  for (const r of rows) {
    if (r.done >= r.goal_m) continue;
    const id = await enqueue(db, { userId: r.user_id, template: 'progress_reminder', kind: 'reminder', dedupeKey: `reminder:${r.id}`, link: `/c/${r.slug}`, vars: { challenge: r.title, left: formatDistance(r.goal_m - r.done, r.units, r.locale), end: formatInstant(r.end_at, r.time_zone, r.locale, { withZone: true }) } });
    if (id) n++;
  }
  return { queued: n };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const loop = process.argv.includes('--loop');
  const run = async () => console.log(JSON.stringify(await tick(), null, 0));
  if (!loop) run().then(() => closePool()).catch((e) => { console.error(e); process.exit(1); });
  else { run(); setInterval(run, 60_000); }
}
