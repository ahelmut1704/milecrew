import { beforeAll, describe, expect, it } from 'vitest';
import { resetDb, svc, as, actorByEmail, gpsRun, challengeBySlug, NOW, uuid } from './helpers';
import { submitActivity, decideActivity, openAppeal, resolveAppeal, myActivities, reviewQueue } from '../src/services/activities';
import { myEnrollments } from '../src/services/enrollments';
import { requireRole } from '../src/services/auth';
import { synthTrace, CITIES } from '../src/seed/gps';
import { many } from '../src/db/pool';

let S: Awaited<ReturnType<typeof resetDb>>;
beforeAll(async () => { S = await resetDb(); });

describe('review flow', () => {
  it('flagged run is pending (provisional), approval moves it to counted on the runner’s screen', async () => {
    const ana = await actorByEmail('ana@milecrew.test');
    const pts = synthTrace({ startMs: NOW - 3 * 3600_000, distanceM: 6000, paceSecPerKm: 330, ...CITIES.london });
    // inject a sustained fast section (16 consecutive readings at ~16 m/s) → flagged
    for (let i = 40; i < 56; i++) pts[i].lat += (i - 39) * 0.0006; // ~16 m/s for 80 s
    for (let i = 56; i < pts.length; i++) pts[i].lat += 16 * 0.0006;
    const body = { clientId: uuid(), source: 'gps_app' as const, startedAt: new Date(pts[0].t).toISOString(), endedAt: new Date(pts[pts.length - 1].t).toISOString(), distanceM: 6000, movingS: 1980, elapsedS: 1990, points: pts, recordedOffline: false };
    const r = await as(ana, (db) => submitActivity(db, ana, body));
    expect(r.activity.status).toBe('pending_review');
    expect(r.activity.flags.map((f: any) => f.code)).toContain('sustained_vehicle_speed');
    let e = (await as(ana, (db) => myEnrollments(db, ana))).find((x) => x.slug === S.current)!;
    expect(e.pending_m).toBeGreaterThan(0);
    const approvedBefore = e.approved_m;

    // runners cannot review
    expect(() => requireRole(ana, 'reviewer')).toThrow();
    const reviewer = await actorByEmail('reviewer@milecrew.test');
    const q = await svc((db) => reviewQueue(db));
    expect(q.some((x) => x.id === r.activity.id)).toBe(true);
    expect(JSON.stringify(q)).not.toMatch(/"(lat|lng|points)"/);
    await as(reviewer, (db) => decideActivity(db, reviewer, r.activity.id, 'accept', 'gps_glitch_ok', 'Single tunnel GPS jump; pace otherwise consistent'));
    e = (await as(ana, (db) => myEnrollments(db, ana))).find((x) => x.slug === S.current)!;
    expect(e.pending_m).toBe(0);
    expect(e.approved_m).toBeGreaterThan(approvedBefore);
    const audit = await svc((db) => many<any>(db, `select action, reason, actor_id from audit_log where entity_id=$1`, [r.activity.id]));
    expect(audit[0]).toMatchObject({ action: 'activity.accept', actor_id: reviewer.userId });
  });

  it('rejected run → appeal → upheld → counted; denied appeals stay rejected; illegal transitions refused', async () => {
    const sam = await actorByEmail('sam@milecrew.test');
    const reviewer = await actorByEmail('reviewer@milecrew.test');
    const acts = await as(sam, (db) => myActivities(db, sam));
    const rejected = acts.find((a) => a.status === 'rejected')!;
    expect(rejected.statusReason).toBe('vehicle_speed');
    const { appealId } = await as(sam, (db) => openAppeal(db, sam, { activityId: rejected.id, message: 'I was on a fast downhill bike path? No — this was a run, please check.' }));
    await expect(as(sam, (db) => openAppeal(db, sam, { activityId: rejected.id, message: 'second appeal please' }))).rejects.toThrow(/already open/);
    await as(reviewer, (db) => resolveAppeal(db, reviewer, appealId, 'upheld', 'Re-checked: GPS drift, not a vehicle'));
    const after = (await as(sam, (db) => myActivities(db, sam))).find((a) => a.id === rejected.id)!;
    expect(after.status).toBe('accepted');
    expect(after.credits[0]).toMatchObject({ status: 'approved' });
    // Accepting an accepted run again is an illegal transition
    await expect(as(reviewer, (db) => decideActivity(db, reviewer, rejected.id, 'accept', 'x'))).rejects.toThrow(/Illegal activity transition/);
  });

  it('duplicate submissions from two sources are resolved before crediting', async () => {
    const lena = await actorByEmail('lena@milecrew.test');
    const g = gpsRun(NOW - 5 * 3600_000, 3, 'berlin');
    const a = await as(lena, (db) => submitActivity(db, lena, g));
    const manual = { clientId: uuid(), source: 'manual' as const, startedAt: g.startedAt, endedAt: g.endedAt, distanceM: 3100, movingS: 1000, elapsedS: 1080 };
    const b = await as(lena, (db) => submitActivity(db, lena, manual));
    expect(a.activity.status).toBe('accepted');
    expect(b.activity.status).toBe('rejected');
    expect(b.activity.statusReason).toBe('duplicate');
    const credits = await svc((db) => many<any>(db, 'select * from challenge_credits where activity_id=$1', [b.activity.id]));
    expect(credits.every((c) => c.status === 'void')).toBe(true);
  });
});
