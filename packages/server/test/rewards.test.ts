import { beforeAll, describe, expect, it } from 'vitest';
import { resetDb, svc, as, actorByEmail, challengeBySlug, gpsRun, NOW } from './helpers';
import { join } from '../src/services/enrollments';
import { submitActivity } from '../src/services/activities';
import { finalizeChallenge, claimReward, myRewards } from '../src/services/finalize';
import { startMembership, cancelMembership, renewalTick, hasEntitlement } from '../src/services/membership';
import { publicChallenge } from '../src/services/views';
import { many, one } from '../src/db/pool';

let S: Awaited<ReturnType<typeof resetDb>>;
beforeAll(async () => { S = await resetDb(); });
const goal = async (cid: string) => (await svc((db) => one<any>(db, 'select id from challenge_goal_options where challenge_id=$1 order by sort limit 1', [cid]))).id;
const after = (c: any) => new Date(c.end_at.getTime() + c.grace_minutes * 60_000 + 49 * 3600_000);

describe('sponsor reward, cause and membership', () => {
  it('sponsor: eligible GPS finisher gets a slot, fulfillment is issued at finalization, claims are single-use', async () => {
    const c = await challengeBySlug(S.sponsor);
    const sam = await actorByEmail('sam@milecrew.test'); // AU: eligible
    const diego = await actorByEmail('diego@milecrew.test'); // MX: not eligible
    for (const a of [sam, diego]) await as(a, async (db) => join(db, a, { challengeId: c.id, goalOptionId: await goal(c.id), acceptedRuleVersion: 1 }, { now: new Date(NOW - 6 * 3600_000) }));
    await as(sam, (db) => submitActivity(db, sam, gpsRun(NOW - 4 * 3600_000, 16, 'sydney')));
    await as(diego, (db) => submitActivity(db, diego, gpsRun(NOW - 4 * 3600_000, 16, 'mexico')));
    // a manual run never qualifies for the sponsor mode
    const manual = await as(diego, (db) => submitActivity(db, diego, { clientId: crypto.randomUUID(), source: 'manual', startedAt: new Date(NOW - 2 * 3600_000).toISOString(), endedAt: new Date(NOW - 3600_000).toISOString(), distanceM: 5000, movingS: 1800, elapsedS: 1800 }));
    const sponsorEnrollment = await svc((db) => one<any>(db, 'select id from enrollments where challenge_id=$1 and user_id=$2', [c.id, diego.userId]));
    expect(manual.credits!.find((x) => x.enrollmentId === sponsorEnrollment.id)).toMatchObject({ creditedM: 0, reasons: ['source_not_accepted'] });
    const ents = await svc((db) => many<any>(db, `select re.status, re.slot from reward_entitlements re join enrollments e on e.id=re.enrollment_id where e.challenge_id=$1`, [c.id]));
    expect(ents).toEqual([{ status: 'reserved', slot: 1 }]);
    expect((await svc((db) => publicChallenge(db, S.sponsor))).campaign!.remaining).toBe(19);
    await svc((db) => finalizeChallenge(db, c.id, { now: after(c) }));
    const r = await as(sam, (db) => myRewards(db, sam));
    expect(r).toHaveLength(1);
    expect(r[0].status).toBe('issued');
    const c1 = await svc((db) => claimReward(db, sam, r[0].id));
    const c2 = await svc((db) => claimReward(db, sam, r[0].id));
    expect(c1).toMatchObject({ claimed: true });
    expect(c2).toEqual({ alreadyClaimed: true });
    await expect(svc((db) => claimReward(db, diego, r[0].id))).rejects.toThrow(/not found/);
    expect(await as(diego, (db) => myRewards(db, diego))).toHaveLength(0);
  });

  it('cause: projected vs confirmed obligation, capped', async () => {
    const c = await challengeBySlug(S.cause);
    const ana = await actorByEmail('ana@milecrew.test');
    await as(ana, async (db) => join(db, ana, { challengeId: c.id, goalOptionId: await goal(c.id), acceptedRuleVersion: 1 }, { now: new Date(NOW - 6 * 3600_000) }));
    await as(ana, (db) => submitActivity(db, ana, gpsRun(NOW - 4 * 3600_000, 5.4)));
    let v = await svc((db) => publicChallenge(db, S.cause));
    expect(v.campaign).toMatchObject({ projectedMinor: 200, confirmedMinor: 0, sentMinor: 0 });
    await svc((db) => finalizeChallenge(db, c.id, { now: after(c) }));
    v = await svc((db) => publicChallenge(db, S.cause));
    expect(v.campaign).toMatchObject({ confirmedMinor: 200, sentMinor: 0, beneficiaryConfirmed: false });
  });

  it('membership sandbox: trial → cancel keeps access to period end → expires; entitlements separate from contests', async () => {
    const ana = await actorByEmail('ana@milecrew.test');
    const { membership: m } = await svc((db) => startMembership(db, ana, 'crew_plus', { trial: true }));
    expect(m.status).toBe('trial');
    expect(await svc((db) => hasEntitlement(db, ana.userId, 'private_crews'))).toBe(true);
    const again = await svc((db) => startMembership(db, ana, 'crew_plus'));
    expect(again.restored).toBe(true);
    await svc((db) => cancelMembership(db, ana, m.id));
    expect(await svc((db) => hasEntitlement(db, ana.userId, 'private_crews'))).toBe(true);
    await svc((db) => renewalTick(db, { now: new Date(Date.now() + 10 * 86_400_000) }));
    const row = await svc((db) => one<any>(db, 'select status from memberships where id=$1', [m.id]));
    expect(row.status).toBe('expired');
  });
});
