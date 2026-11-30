import { beforeAll, describe, expect, it } from 'vitest';
import { resetDb, svc, as, actorByEmail, challengeBySlug, gpsRun, NOW } from './helpers';
import { join } from '../src/services/enrollments';
import { createCheckout, handleWebhook, buildSandboxEvent } from '../src/services/payments';
import { cancelChallenge } from '../src/services/ops';
import { createDraft } from '../src/services/challenges';
import { submitActivity } from '../src/services/activities';
import { dispatchDue, enqueue, setTransport, inQuietHours } from '../src/services/notifications';
import { finalizeChallenge } from '../src/services/finalize';
import { publicChallenge } from '../src/services/views';
import { integrity } from '../src/services/ledger';
import { tx, many, one } from '../src/db/pool';
import { founderMetrics, creatorFunnel, hostReport } from '../src/services/reports';

let S: Awaited<ReturnType<typeof resetDb>>;
beforeAll(async () => { S = await resetDb(); });
const goal = async (cid: string) => (await svc((db) => one<any>(db, 'select id from challenge_goal_options where challenge_id=$1 order by sort limit 1', [cid]))).id;

describe('operations', () => {
  it('cancellation: enrollments cancelled, captured test entries refunded in full, runners told why', async () => {
    const paid = await challengeBySlug(S.paidOpen);
    const ana = await actorByEmail('ana@milecrew.test');
    const j = await as(ana, async (db) => join(db, ana, { challengeId: paid.id, goalOptionId: await goal(paid.id), acceptedRuleVersion: 1 }));
    const co = await svc((db) => createCheckout(db, ana, j.enrollment.id));
    const ev = buildSandboxEvent(co.intent.provider_ref, 'captured');
    await svc((db) => handleWebhook(db, ev.body, ev.signature));
    expect((await svc((db) => one<any>(db, 'select status from enrollments where id=$1', [j.enrollment.id]))).status).toBe('active');
    const admin = await actorByEmail('admin@milecrew.test');
    await expect(svc((db) => cancelChallenge(db, ana, paid.id, 'nope'))).rejects.toThrow();
    const r = await svc((db) => cancelChallenge(db, admin, paid.id, 'Sandbox maintenance window'));
    expect(r.refunds).toBe(1);
    expect((await svc((db) => one<any>(db, 'select status from payment_intents where id=$1', [co.intent.id]))).status).toBe('refunded');
    const pool = await svc((db) => one<any>(db, `select coalesce(sum(amount_minor),0)::int s from ledger_entries where account=$1`, [`pool:${paid.id}`]));
    expect(pool.s).toBe(0);
    expect((await svc((db) => publicChallenge(db, S.paidOpen))).view).toBe('cancelled');
    const msg = await svc((db) => one<any>(db, `select body from message_deliveries where template='challenge_cancelled' and user_id=$1`, [ana.userId]));
    expect(msg.body).toContain('Sandbox maintenance window');
    const log = await svc((db) => one<any>(db, `select actor_id, reason from audit_log where action='challenge.cancelled' and entity_id=$1`, [paid.id]));
    expect(log).toEqual({ actor_id: admin.userId, reason: 'Sandbox maintenance window' });
    expect((await svc((db) => integrity(db))).ok).toBe(true);
  });

  it('notification retry: failed sends retry with backoff; dedupe keys prevent double sends; quiet hours defer reminders', async () => {
    const ana = await actorByEmail('ana@milecrew.test');
    await svc((db) => db.query(`update message_deliveries set status='sent' where status='queued'`));
    const id1 = await svc((db) => enqueue(db, { userId: ana.userId, template: 'first_run_accepted', kind: 'transactional', dedupeKey: 'test:retry', vars: { challenge: 'X', distance: '5 km' } }));
    const id2 = await svc((db) => enqueue(db, { userId: ana.userId, template: 'first_run_accepted', kind: 'transactional', dedupeKey: 'test:retry', vars: { challenge: 'X', distance: '5 km' } }));
    expect(id1).toBeTruthy();
    expect(id2).toBeNull();
    let calls = 0;
    setTransport(async () => { calls++; if (calls === 1) throw new Error('smtp 451 try later'); });
    const r1 = await dispatchDue(10);
    expect(r1.failed).toBe(1);
    const row = await svc((db) => one<any>(db, `select status, attempts, scheduled_for from message_deliveries where id=$1`, [id1]));
    expect(row.status).toBe('queued');
    expect(row.attempts).toBe(1);
    const r2 = await dispatchDue(10, new Date(row.scheduled_for.getTime() + 1000));
    expect(r2.sent).toBe(1);
    const r3 = await dispatchDue(10, new Date(row.scheduled_for.getTime() + 2000));
    expect(r3.sent).toBe(0);
    expect(calls).toBe(2);
    expect(inQuietHours(22, 21, 8)).toBe(true);
    expect(inQuietHours(12, 21, 8)).toBe(false);
    // reminders suppressed when the runner turned them off
    await svc((db) => db.query('update notification_preferences set reminders=false where user_id=$1', [ana.userId]));
    expect(await svc((db) => enqueue(db, { userId: ana.userId, template: 'progress_reminder', kind: 'reminder', dedupeKey: 'test:rem', vars: {} }))).toBeNull();
    setTransport(async () => {});
  });

  it('offline run submitted within the grace window counts; after grace it does not; grace never extends running time', async () => {
    const c = await challengeBySlug(S.current);
    const diego = await actorByEmail('diego@milecrew.test');
    const runStart = c.end_at.getTime() - 50 * 60_000;
    const ok = await as(diego, (db) => submitActivity(db, diego, { ...gpsRun(runStart, 5, 'mexico', 330), recordedOffline: true }, { now: new Date(c.end_at.getTime() + 20 * 3600_000) }));
    expect(ok.credits!.find((x) => x.status === 'approved')!.creditedM).toBeGreaterThan(4900);
    const late = await as(diego, (db) => submitActivity(db, diego, { ...gpsRun(runStart - 3 * 3600_000, 5, 'mexico', 330), recordedOffline: true }, { now: new Date(c.end_at.getTime() + 25 * 3600_000) }));
    expect(late.credits!.every((x) => x.creditedM === 0)).toBe(true);
    expect(late.credits![0].reasons).toEqual(['late_submission']);
    const evt = await svc((db) => one<any>(db, `select count(*)::int n from product_events where name='offline_sync_succeeded' and user_id=$1`, [diego.userId]));
    expect(evt.n).toBe(2);
  });

  it('DST: drafts surface nonexistent / ambiguous local times to the host before publication', async () => {
    const admin = await actorByEmail('admin@milecrew.test');
    const host = await svc((db) => one<any>(db, `select id from host_profiles where slug='milecrew-weekly'`));
    const r = await svc((db) => createDraft(db, admin, { title: 'DST edge week', hostId: host.id, timeZone: 'America/New_York', startLocal: '2027-03-14T02:30', endLocal: '2027-03-20T20:00', goalOptionsM: [5000] }));
    expect(r.timeResolution.start).toMatchObject({ kind: 'nonexistent', resolvedWall: '2027-03-14T03:30' });
    expect(r.timeResolution.end).toBeNull();
    const r2 = await svc((db) => createDraft(db, admin, { title: 'DST edge fall', hostId: host.id, timeZone: 'Europe/Berlin', startLocal: '2026-10-19T06:00', endLocal: '2026-10-25T02:30', goalOptionsM: [5000] }));
    expect(r2.timeResolution.end).toMatchObject({ kind: 'ambiguous', instant: '2026-10-25T00:30:00.000Z' });
  });

  it('free finalization is idempotent across concurrent workers', async () => {
    const c = await challengeBySlug(S.global);
    const after = new Date(c.end_at.getTime() + c.grace_minutes * 60_000 + 49 * 3600_000);
    const rs = await Promise.all([1, 2, 3, 4].map(() => tx('service', (db) => finalizeChallenge(db, c.id, { now: after }))));
    expect(rs.filter((r: any) => r.finalized)).toHaveLength(1);
    expect(rs.filter((r: any) => r.alreadyFinalized)).toHaveLength(3);
    const audits = await svc((db) => many(db, `select 1 from audit_log where action='challenge.finalized' and entity_id=$1`, [c.id]));
    expect(audits).toHaveLength(1);
  });

  it('audit log is immutable; reports exclude demo/staff; host reports hide small groups', async () => {
    await expect(svc((db) => db.query('delete from audit_log'))).rejects.toThrow(/append-only/);
    const m = await svc((db) => founderMetrics(db));
    expect(m.signups).toBe(0); // all seeded users are demo/staff
    const mi = await svc((db) => founderMetrics(db, { includeInternal: true }));
    expect(mi.activated).toBeGreaterThan(0);
    expect(mi.uniqueJoiners).toBeLessThanOrEqual(mi.joins);
    const f = await svc((db) => creatorFunnel(db, { includeInternal: true }));
    expect(f.map((x) => x.code)).toContain('maya-shorts');
    const cur = await challengeBySlug(S.current);
    const h = await svc((db) => hostReport(db, cur.id));
    expect(h.joined).toBe('<5');
  });
});
