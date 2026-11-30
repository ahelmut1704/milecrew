import { beforeAll, describe, expect, it } from 'vitest';
import { resetDb, svc, as, actorByEmail, challengeBySlug, gpsRun, NOW } from './helpers';
import { join } from '../src/services/enrollments';
import { createCheckout, handleWebhook, buildSandboxEvent } from '../src/services/payments';
import { publishPolicy, currentPolicy } from '../src/services/markets';
import { publicChallenge, crewProgress } from '../src/services/views';
import { checkInvite } from '../src/services/challenges';
import { submitActivity } from '../src/services/activities';
import { exportData, deleteAccount } from '../src/services/privacy';
import { many, one } from '../src/db/pool';

let S: Awaited<ReturnType<typeof resetDb>>;
beforeAll(async () => { S = await resetDb(); });
const ruleV = async (cid: string) => (await svc((db) => one<any>(db, 'select version from rule_versions where challenge_id=$1 order by version desc limit 1', [cid]))).version;
const goal = async (cid: string) => (await svc((db) => one<any>(db, 'select id from challenge_goal_options where challenge_id=$1 order by sort limit 1', [cid]))).id;

describe('market policy', () => {
  it('paid entry: allowed in GB (sandbox), blocked in DE and MX; free still works there', async () => {
    const paid = await challengeBySlug(S.paidOpen);
    const lena = await actorByEmail('lena@milecrew.test'); // DE
    const diego = await actorByEmail('diego@milecrew.test'); // MX
    const v = await ruleV(paid.id);
    await expect(as(lena, async (db) => join(db, lena, { challengeId: paid.id, goalOptionId: await goal(paid.id), acceptedRuleVersion: v }))).rejects.toMatchObject({ code: 'unavailable_in_market', status: 451 });
    await expect(as(diego, async (db) => join(db, diego, { challengeId: paid.id, goalOptionId: await goal(paid.id), acceptedRuleVersion: v }))).rejects.toMatchObject({ code: 'unavailable_in_market' });
    const glob = await challengeBySlug(S.global);
    const r = await as(lena, async (db) => join(db, lena, { challengeId: glob.id, goalOptionId: await goal(glob.id), acceptedRuleVersion: await ruleV(glob.id) }));
    expect(r.created).toBe(true);
  });

  it('switching a market off blocks enrollment and checkout server-side; versions are audited; captured-after-close is refunded', async () => {
    const paid = await challengeBySlug(S.paidOpen);
    const ana = await actorByEmail('ana@milecrew.test'); // GB
    const admin = await actorByEmail('admin@milecrew.test');
    const v = await ruleV(paid.id);
    const j = await as(ana, async (db) => join(db, ana, { challengeId: paid.id, goalOptionId: await goal(paid.id), acceptedRuleVersion: v }));
    expect(j.enrollment.status).toBe('registered');
    const co = await svc((db) => createCheckout(db, ana, j.enrollment.id));
    // ops disables paid entry in GB (new version)
    const gb = await svc((db) => currentPolicy(db, 'GB'));
    await svc((db) => publishPolicy(db, admin.userId, 'GB', { ...gb!.capabilities, paid_entry: { enabled: false, note: 'paused pending review' } }, 'pause GB paid sandbox'));
    expect((await svc((db) => currentPolicy(db, 'GB')))!.version).toBe(2);
    await expect(svc((db) => createCheckout(db, ana, j.enrollment.id))).rejects.toMatchObject({ code: 'unavailable_in_market' });
    // A payment that completes anyway is refunded at the capture checkpoint — the obligation isn't silently dropped
    const ev = buildSandboxEvent(co.intent.provider_ref, 'captured');
    const res = await svc((db) => handleWebhook(db, ev.body, ev.signature));
    expect(res).toEqual({ refunded: true });
    const pi = await svc((db) => one<any>(db, 'select status from payment_intents where id=$1', [co.intent.id]));
    expect(pi.status).toBe('refunded');
    // free participation still works in GB
    const glob = await challengeBySlug(S.global);
    expect((await as(ana, async (db) => join(db, ana, { challengeId: glob.id, goalOptionId: await goal(glob.id), acceptedRuleVersion: await ruleV(glob.id) }))).created).toBe(true);
    const audit = await svc((db) => many<any>(db, `select action from audit_log where entity_type='market_policy'`));
    expect(audit).toHaveLength(1);
  });

  it('sponsor reward: runner in a market without the perk can still join, without a reward entitlement', async () => {
    const sp = await challengeBySlug(S.sponsor);
    const diego = await actorByEmail('diego@milecrew.test'); // MX: no sponsor_perk
    const r = await as(diego, async (db) => join(db, diego, { challengeId: sp.id, goalOptionId: await goal(sp.id), acceptedRuleVersion: await ruleV(sp.id) }));
    expect(r.enrollment.reward_eligible).toBe(false);
    const sam = await actorByEmail('sam@milecrew.test'); // AU: sponsor_perk on
    const r2 = await as(sam, async (db) => join(db, sam, { challengeId: sp.id, goalOptionId: await goal(sp.id), acceptedRuleVersion: await ruleV(sp.id) }));
    expect(r2.enrollment.reward_eligible).toBe(true);
  });
});

describe('isolation and privacy', () => {
  it('row-level security: a runner reads only their own activities, never traces or others’ ledger', async () => {
    const ana = await actorByEmail('ana@milecrew.test');
    const mine = await as(ana, (db) => many<any>(db, 'select user_id from activities'));
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((r) => r.user_id === ana.userId)).toBe(true);
    expect(await as(ana, (db) => many(db, 'select * from activity_traces'))).toHaveLength(0);
    expect((await as(ana, (db) => many<any>(db, 'select user_id from ledger_entries'))).every((r) => r.user_id === ana.userId)).toBe(true);
    await expect(as(ana, (db) => db.query(`insert into ledger_transactions(kind, idempotency_key, is_test) values ('fee','x',true)`))).rejects.toThrow(/permission denied/);
    await expect(as(ana, (db) => db.query(`update activities set status='accepted' where user_id <> $1`, [ana.userId])).then((r) => r.rowCount)).resolves.toBe(0);
    const reviewer = await actorByEmail('reviewer@milecrew.test');
    expect((await as(reviewer, (db) => many(db, 'select activity_id from activity_traces'))).length).toBeGreaterThan(0);
  });

  it('private challenge requires an invite; stale/revoked invites explain themselves; crew data is members-only', async () => {
    const priv = await challengeBySlug(S.private);
    const sam = await actorByEmail('sam@milecrew.test');
    await expect(svc((db) => publicChallenge(db, S.private, { actor: sam }))).rejects.toMatchObject({ code: 'not_found' });
    const viaInvite = await svc((db) => publicChallenge(db, S.private, { actor: sam, inviteCode: 'southside-thu' }));
    expect(viaInvite.title).toBe('Southside Thursday Crew');
    expect(await svc((db) => checkInvite(db, 'southside-old'))).toMatchObject({ ok: false, reason: 'expired' });
    expect(await svc((db) => checkInvite(db, 'nope'))).toMatchObject({ ok: false, reason: 'unknown' });
    await expect(as(sam, (db) => join(db, sam, { challengeId: priv.id, goalOptionId: undefined, customGoalM: 8000, acceptedRuleVersion: 1, inviteCode: 'southside-old' }))).rejects.toThrow(/expired/);
    await expect(as(sam, (db) => join(db, sam, { challengeId: priv.id, customGoalM: 8000, acceptedRuleVersion: 1 }))).rejects.toMatchObject({ code: 'not_found' });
    // cross-crew isolation: not a member → can't see the crew list
    await expect(as(sam, (db) => crewProgress(db, sam, priv.id))).rejects.toMatchObject({ code: 'forbidden' });
    const r = await as(sam, async (db) => join(db, sam, { challengeId: priv.id, goalOptionId: await goal(priv.id), acceptedRuleVersion: 1, inviteCode: 'southside-thu' }));
    expect(r.created).toBe(true);
    const crew = await as(sam, (db) => crewProgress(db, sam, priv.id));
    expect(crew).toHaveLength(1);
    // host from another crew can't see it either
    const maya = await actorByEmail('maya@milecrew.test');
    await expect(as(maya, (db) => crewProgress(db, maya, priv.id))).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('publicly visible records contain no precise routes', async () => {
    for (const slug of [S.current, S.global, S.sponsor, S.cause, S.previous]) {
      const v = await svc((db) => publicChallenge(db, slug));
      expect(JSON.stringify(v)).not.toMatch(/"(lat|lng|points|segments|trace)"/);
    }
  });

  it('export includes my own data; deletion removes personal data but keeps pseudonymous settlement records', async () => {
    const lena = await actorByEmail('lena@milecrew.test');
    await as(lena, (db) => submitActivity(db, lena, gpsRun(NOW - 7 * 3600_000, 2, 'berlin')));
    const ex = await svc((db) => exportData(db, lena));
    expect(ex.account.email).toBe('lena@milecrew.test');
    expect(ex.activities.length).toBeGreaterThan(0);
    await svc((db) => deleteAccount(db, lena));
    const u = await svc((db) => one<any>(db, 'select email, email_hash, deleted_at from users where id=$1', [lena.userId]));
    expect(u.email).toBeNull();
    expect(u.deleted_at).not.toBeNull();
    expect((await svc((db) => many(db, 'select 1 from activities where user_id=$1', [lena.userId])))).toHaveLength(0);
    expect((await svc((db) => many(db, 'select 1 from enrollments where user_id=$1', [lena.userId]))).length).toBeGreaterThan(0);
  });
});
