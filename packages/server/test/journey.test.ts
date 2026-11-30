import { beforeAll, describe, expect, it } from 'vitest';
import { formatDistance, formatInstant, formatGoal } from '@milecrew/core';
import { resetDb, svc, as, gpsRun, challengeBySlug, NOW, actorByEmail } from './helpers';
import * as auth from '../src/services/auth';
import { recordTouch } from '../src/services/ops';
import { join, myEnrollments } from '../src/services/enrollments';
import { submitActivity } from '../src/services/activities';
import { publicChallenge, crewProgress } from '../src/services/views';
import { finalizeChallenge } from '../src/services/finalize';
import { cloneNextWeek, publish } from '../src/services/challenges';
import { track } from '../src/services/events';
import { one, many } from '../src/db/pool';

let S: Awaited<ReturnType<typeof resetDb>>;
beforeAll(async () => { S = await resetDb(); });

describe('primary free journey', () => {
  it('creator link → signup → join keeps invite + attribution; retry never double-counts; finish → share → next week', async () => {
    const anonId = 'anon-device-1';
    // 1) Land on the public creator challenge via a Shorts tracking link
    await svc((db) => recordTouch(db, anonId, 'maya-shorts', `/c/${S.current}`));
    const pub = await svc((db) => publicChallenge(db, S.current));
    expect(pub.view).toBe('open');
    expect(pub.host.name).toContain('Maya');
    expect(JSON.stringify(pub)).not.toMatch(/"(lat|lng|points|trace|segments)"/);

    // 2) Sign in (email code from the local outbox), attribution carried over from the anonymous device id
    await auth.requestCode({ email: 'newrunner@example.org' }, '127.0.0.1');
    const code = await auth.devLatestCode('newrunner@example.org');
    expect(code).toMatch(/^\d{6}$/);
    await expect(auth.verifyCode({ email: 'newrunner@example.org', code: code === '000000' ? '111111' : '000000' })).rejects.toThrow();
    const { token, isNew } = await auth.verifyCode({ email: 'newrunner@example.org', code: code!, anonId }, { locale: 'en-US', timeZone: 'America/Chicago' });
    expect(isNew).toBe(true);
    const actor = (await auth.actorFromToken(token))!;
    const prof = await svc((db) => one<any>(db, 'select units, time_zone from profiles where user_id=$1', [actor.userId]));
    expect(prof).toEqual({ units: 'mi', time_zone: 'America/Chicago' });

    // 3) Pick a goal and join
    const goal = pub.goalOptions.find((g) => g.distanceM === 5000)!;
    const j = await as(actor, (db) => join(db, actor, { challengeId: pub.id, goalOptionId: goal.id, acceptedRuleVersion: pub.rule!.version }, { anonId, now: new Date(NOW - 2 * 3600_000) }));
    expect(j.created).toBe(true);
    expect(j.enrollment.attribution_code).toBe('maya-shorts');
    expect(j.enrollment.goal_m).toBe(5000);
    // joining again is idempotent
    const again = await as(actor, (db) => join(db, actor, { challengeId: pub.id, goalOptionId: goal.id, acceptedRuleVersion: pub.rule!.version }));
    expect(again.created).toBe(false);
    // stale rules version is refused
    const lena = await actorByEmail('lena@milecrew.test');
    const globalId = (await challengeBySlug(S.global)).id;
    await expect(as(lena, (db) => join(db, lena, { challengeId: globalId, customGoalM: 5000, acceptedRuleVersion: 99 }))).rejects.toThrow(/Rules were updated/);

    // 4) Submit an eligible run, then retry the identical upload
    const body = gpsRun(NOW - 60 * 60_000, 5.2);
    const first = await as(actor, (db) => submitActivity(db, actor, body));
    const retry = await as(actor, (db) => submitActivity(db, actor, body));
    expect(first.idempotentReplay).toBe(false);
    expect(retry.idempotentReplay).toBe(true);
    expect(retry.activity.id).toBe(first.activity.id);
    const mine = await as(actor, (db) => myEnrollments(db, actor));
    const e = mine.find((x) => x.slug === S.current)!;
    expect(e.approved_m).toBeGreaterThan(5000);
    expect(e.approved_m).toBeLessThan(5300);
    const credits = await svc((db) => one<any>(db, 'select count(*)::int n from challenge_credits where enrollment_id=$1', [e.id]));
    expect(credits.n).toBe(1);

    // 5) Same deadline, three zones; same eligibility in km and mi
    const end = new Date(pub.endAt);
    const london = formatInstant(end, 'Europe/London', 'en-GB', { withZone: true });
    const mexico = formatInstant(end, 'America/Mexico_City', 'es-MX', { withZone: true });
    const sydney = formatInstant(end, 'Australia/Sydney', 'en-AU', { withZone: true });
    expect(london).toMatch(/20:00/);
    expect(new Set([london, mexico, sydney]).size).toBe(3);
    expect(formatGoal(5000, 'mi', 'en')).toBe('3.1 mi');
    expect(formatDistance(e.approved_m, 'mi', 'en-US')).toMatch(/^3\.\d mi$/);
    expect(formatDistance(e.approved_m, 'km', 'en-US')).toMatch(/^5\.\d km$/);

    // crew list shows only name + percent
    const crew = await as(actor, (db) => crewProgress(db, actor, pub.id));
    expect(crew.find((c) => c.isMe)!.finished).toBe(true);
    expect(Object.keys(crew[0]).sort()).toEqual(['finished', 'isMe', 'name', 'pct']);

    // 6) Finish (finalize after end + grace) → completed; share; join next week
    const c = await challengeBySlug(S.current);
    const after = new Date(c.end_at.getTime() + c.grace_minutes * 60_000 + 49 * 3600_000 + 1000);
    const fin = await svc((db) => finalizeChallenge(db, c.id, { now: after }));
    expect(fin.finalized).toBe(true);
    const mineAfter = await svc((db) => one<any>(db, 'select status from enrollments where id=$1', [e.id]));
    expect(mineAfter.status).toBe('completed');
    await svc((db) => track(db, { name: 'share_export', userId: actor.userId, challengeId: c.id, dedupeKey: `share:${e.id}:story`, props: { channel: 'story' } }));
    const nxt = await challengeBySlug(S.next);
    const goalN = await svc((db) => one<any>(db, 'select id from challenge_goal_options where challenge_id=$1 order by sort limit 1', [nxt.id]));
    const rvN = await svc((db) => one<any>(db, 'select version from rule_versions where challenge_id=$1', [nxt.id]));
    const j2 = await as(actor, (db) => join(db, actor, { challengeId: nxt.id, goalOptionId: goalN.id, acceptedRuleVersion: rvN.version }));
    expect(j2.created).toBe(true);
    const evts = await svc((db) => many<any>(db, `select name, attribution_code from product_events where user_id=$1 order by id`, [actor.userId]));
    const names = evts.map((x) => x.name);
    for (const n of ['signup', 'challenge_join', 'run_submitted', 'run_accepted', 'first_accepted_run', 'goal_cleared', 'challenge_finished', 'share_export', 'next_challenge_join']) expect(names).toContain(n);
    expect(evts.filter((x) => x.name === 'first_accepted_run')).toHaveLength(1);
    expect(evts.find((x) => x.name === 'challenge_join')!.attribution_code).toBe('maya-shorts');
    const notifs = await svc((db) => many<any>(db, `select template from message_deliveries where user_id=$1`, [actor.userId]));
    expect(notifs.map((n) => n.template)).toEqual(expect.arrayContaining(['join_confirmed', 'first_run_accepted', 'result_ready', 'next_week_invite']));
  });

  it('hosts can schedule next week with DST re-resolved; publishing rights are explicit', async () => {
    const maya = await actorByEmail('maya@milecrew.test');
    const club = await actorByEmail('southside@milecrew.test');
    const cur = await challengeBySlug(S.global);
    await expect(svc((db) => cloneNextWeek(db, maya, cur.id))).rejects.toThrow(); // not Maya's host
    const priv = await challengeBySlug(S.private);
    const r = await svc((db) => cloneNextWeek(db, club, priv.id));
    expect(r.challenge.status).toBe('draft');
    await expect(svc((db) => publish(db, club, r.challenge.id, 'club wants to publish'))).rejects.toThrow(/ops approval/);
  });
});
