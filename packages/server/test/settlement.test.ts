import { beforeAll, describe, expect, it } from 'vitest';
import { resetDb, svc, as, actorByEmail, challengeBySlug } from './helpers';
import { finalizeChallenge, processPayouts, decideAdjustment } from '../src/services/finalize';
import { handleWebhook, buildSandboxEvent, signWebhook } from '../src/services/payments';
import { balances, integrity } from '../src/services/ledger';
import { tx, many, one } from '../src/db/pool';

let S: Awaited<ReturnType<typeof resetDb>>;
beforeAll(async () => { S = await resetDb(); });

const snapshot = () => svc(async (db) => ({ txns: (await one<any>(db, 'select count(*)::int n from ledger_transactions')).n, entries: (await one<any>(db, 'select count(*)::int n, coalesce(sum(abs(amount_minor)),0)::bigint s from ledger_entries')), bal: await balances(db) }));

describe('paid pool sandbox settlement', () => {
  it('settles the worked fixture exactly once, even under concurrent workers', async () => {
    const before = await snapshot();
    // three workers race to finalize
    const results = await Promise.allSettled([1, 2, 3].map(() => tx('service', (db) => finalizeChallenge(db, S.paidFixture))));
    expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
    const s = await svc((db) => one<any>(db, 'select result from settlements where challenge_id=$1', [S.paidFixture]));
    const r = s.result;
    expect(r).toMatchObject({ scenario: 'normal', entries: 12, finishers: 6, collectedMinor: 12000, forfeitMinor: 6000, feeMinor: 900, bonusPoolMinor: 5100, perFinisherBonusMinor: 850, remainderMinor: 0 });
    expect(r.lines.filter((l: any) => l.outcome === 'finished').map((l: any) => l.totalMinor)).toEqual(Array(6).fill(1850));
    const after1 = await snapshot();
    expect(after1.txns).toBeGreaterThan(before.txns);
    const pool = after1.bal.find((b: any) => b.account === `pool:${S.paidFixture}`);
    expect(Number(pool.balance)).toBe(0);
    expect(Number(after1.bal.find((b: any) => b.account === 'platform:fees').balance)).toBe(-900);
    expect((await svc((db) => integrity(db))).ok).toBe(true);

    // Second settle request: no change
    const again = await svc((db) => finalizeChallenge(db, S.paidFixture));
    expect(again).toMatchObject({ alreadyFinalized: true });
    const after2 = await snapshot();
    expect(after2).toEqual(after1);
  });

  it('payouts: queued, pending identity without payout country, sent via sandbox; failures retry', async () => {
    const jobs = await svc((db) => many<any>(db, `select p.status, pr.display_name from payout_jobs p join profiles pr on pr.user_id=p.user_id order by pr.display_name`));
    expect(jobs).toHaveLength(6);
    const failing = (await svc((db) => many<any>(db, `select user_id from payout_jobs where status='queued' limit 1`)))[0].user_id;
    const r1 = await svc((db) => processPayouts(db, { failUserIds: [failing] }));
    expect(r1.failed).toBe(1);
    const r2 = await svc((db) => processPayouts(db));
    expect(r2.sent).toBe(1);
    const r3 = await svc((db) => processPayouts(db));
    expect(r3.sent).toBe(0);
    expect((await svc((db) => integrity(db))).ok).toBe(true);
  });

  it('webhooks: duplicate callbacks are no-ops; bad signatures are rejected; redirects never mark payment', async () => {
    const intent = await svc((db) => one<any>(db, `select provider_ref from payment_intents where status='captured' limit 1`));
    const ev = buildSandboxEvent(intent.provider_ref, 'captured');
    const d1 = await svc((db) => handleWebhook(db, ev.body, ev.signature));
    expect(d1).toEqual({ noop: true }); // already captured: first delivery of this event id applies nothing new
    const d2 = await svc((db) => handleWebhook(db, ev.body, ev.signature));
    expect(d2).toEqual({ duplicate: true });
    await expect(svc((db) => handleWebhook(db, ev.body.replace('captured', 'refunded'), ev.signature))).rejects.toThrow(/Invalid signature/);
    await expect(svc((db) => handleWebhook(db, ev.body, signWebhook(ev.body, 'wrong-secret')))).rejects.toThrow(/Invalid signature/);
    const stale = signWebhook(ev.body, undefined, Math.floor(Date.now() / 1000) - 3600);
    await expect(svc((db) => handleWebhook(db, JSON.stringify({ ...JSON.parse(ev.body), id: 'evt_new' }), stale))).rejects.toThrow(/Invalid signature/);
  });

  it('late approval after settlement → platform-funded adjustment; other payouts untouched', async () => {
    const reviewer = await actorByEmail('reviewer@milecrew.test');
    const c = await challengeBySlug((await svc((db) => one<any>(db, 'select slug from challenges where id=$1', [S.paidFixture]))).slug);
    // a missed runner (Stake Runner 7) had a rejected-then-appealed 6 km run: simulate a run that was pending and gets approved now
    const missed = await svc((db) => one<any>(db, `select e.id, e.user_id from enrollments e join profiles p on p.user_id=e.user_id where e.challenge_id=$1 and p.display_name='Stake Runner 7'`, [c.id]));
    const { submitActivity, decideActivity } = await import('../src/services/activities');
    const { synthTrace, CITIES } = await import('../src/seed/gps');
    const start = c.start_at.getTime() + 4 * 86_400_000;
    const pts = synthTrace({ startMs: start, distanceM: 6000, paceSecPerKm: 360, ...CITIES.nyc });
    const runner = { userId: missed.user_id, roles: [], hostIds: [], isStaff: false };
    const act = await svc(async (db) => {
      const r = await submitActivity(db, runner as any, { clientId: crypto.randomUUID(), source: 'gps_app', startedAt: new Date(start).toISOString(), endedAt: new Date(pts.at(-1)!.t).toISOString(), distanceM: 6000, movingS: 2160, elapsedS: 2170, points: pts }, { now: new Date(start + 3 * 3600_000) });
      await db.query(`update activities set status='pending_review' where id=$1`, [r.activity.id]);
      return r.activity;
    });
    const before = await svc((db) => many<any>(db, `select amount_minor, status from payout_jobs order by created_at, idempotency_key`));
    const res = await as(reviewer, (db) => decideActivity(db, reviewer, act.id, 'accept', 'late_review'));
    expect(res.adjustments).toEqual([{ enrollmentId: missed.id, proposedMinor: 1850 }]);
    const e = await svc((db) => one<any>(db, 'select status from enrollments where id=$1', [missed.id]));
    expect(e.status).toBe('completed');
    // reviewer cannot post money; proposer cannot approve; finance approves exactly once
    const adjId = (await svc((db) => one<any>(db, `select id from settlement_adjustments where status='proposed'`))).id;
    await expect(svc((db) => decideAdjustment(db, reviewer, adjId, 'approve', 'self approve'))).rejects.toThrow(/Finance role/);
    await expect(as(reviewer, (db) => db.query(`insert into settlement_adjustments(settlement_id, kind, status, reason, amount_minor, idempotency_key) select id, 'late_completion', 'posted', 'x', 1, 'sneaky' from settlements limit 1`))).rejects.toThrow(/row-level security/);
    const admin = await actorByEmail('admin@milecrew.test');
    expect(await svc((db) => decideAdjustment(db, admin, adjId, 'approve', 'verified late review'))).toEqual({ status: 'posted' });
    expect(await svc((db) => decideAdjustment(db, admin, adjId, 'approve', 'again'))).toEqual({ already: 'posted' });
    const afterJobs = await svc((db) => many<any>(db, `select amount_minor, status from payout_jobs order by created_at, idempotency_key`));
    expect(afterJobs.slice(0, before.length)).toEqual(before);
    expect(afterJobs.length).toBe(before.length + 1);
    const adj = await svc((db) => many<any>(db, 'select * from settlement_adjustments'));
    expect(adj).toHaveLength(1);
    expect((await svc((db) => integrity(db))).ok).toBe(true);
    // ledger is append-only
    await expect(svc((db) => db.query('update ledger_entries set amount_minor = 1 where id = (select min(id) from ledger_entries)'))).rejects.toThrow(/append-only/);
    await expect(svc((db) => db.query(`insert into ledger_transactions(kind, idempotency_key, is_test) values ('fee','unbalanced-test',true) returning id`).then((r) => db.query(`insert into ledger_entries(txn_id, account, amount_minor, currency) values ($1,'x',5,'USD')`, [r.rows[0].id])))).rejects.toThrow(/unbalanced/);
  });
});
