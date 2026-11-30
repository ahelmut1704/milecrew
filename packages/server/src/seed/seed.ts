/**
 * Local demo seed. ALL DATA IS DEMO / TEST DATA: demo users are flagged is_demo, sponsors and beneficiaries are
 * fictitious and labelled "(demo)", all money is sandbox test money. Times are relative to "now" so the demo works
 * on any date. Built through the real services so states, credits and ledgers are consistent.
 */
import crypto from 'node:crypto';
import { type Actor, type Db, closePool, one, tx } from '../db/pool';
import { migrate } from '../db/migrate';
import * as challenges from '../services/challenges';
import { join } from '../services/enrollments';
import { submitActivity, decideActivity, openAppeal } from '../services/activities';
import { advanceLifecycles, finalizeChallenge } from '../services/finalize';
import { buildSandboxEvent, createCheckout, handleWebhook } from '../services/payments';
import { loadActor } from '../services/auth';
import { synthTrace, CITIES } from './gps';
import { ARTICLES } from './articles';

const H = 3600_000;
const D = 24 * H;
const uuid = () => crypto.randomUUID();

function wall(now: number, tz: string, dayOffset: number, hhmm: string) {
  const d = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now + dayOffset * D));
  return `${d}T${hhmm}`;
}

const FULL = { free_participation: { enabled: true }, paid_entry: { enabled: true, environment: 'sandbox', currencies: ['USD', 'GBP'] }, withdrawal: { enabled: true, environment: 'sandbox', currencies: ['USD', 'GBP'] }, sponsor_perk: { enabled: true, environment: 'sandbox' }, charity_campaign: { enabled: true, environment: 'sandbox' }, membership: { enabled: true, environment: 'sandbox' } };
const MARKETS: Record<string, any> = {
  GB: FULL,
  US: FULL,
  DE: { free_participation: { enabled: true }, sponsor_perk: { enabled: true, environment: 'sandbox' }, charity_campaign: { enabled: true, environment: 'sandbox' }, membership: { enabled: true, environment: 'sandbox' }, paid_entry: { enabled: false, note: 'No reviewed program for DE' }, withdrawal: { enabled: false } },
  MX: { free_participation: { enabled: true }, charity_campaign: { enabled: true, environment: 'sandbox' } },
  AU: { free_participation: { enabled: true }, sponsor_perk: { enabled: true, environment: 'sandbox' }, membership: { enabled: true, environment: 'sandbox' } },
  ZZ: { free_participation: { enabled: true } },
};

async function user(db: Db, email: string, p: { name: string; locale: string; units: 'km' | 'mi'; tz: string; country: string | null; payout?: string | null; staff?: boolean; demo?: boolean }) {
  const u = await one<{ id: string }>(db, 'insert into users(email, is_staff, is_demo) values ($1,$2,$3) returning id', [email, !!p.staff, p.demo ?? true]);
  await db.query('insert into profiles(user_id, display_name, locale, units, time_zone, residence_country, payout_country) values ($1,$2,$3,$4,$5,$6,$7)', [u!.id, p.name, p.locale, p.units, p.tz, p.country, p.payout ?? null]);
  await db.query('insert into notification_preferences(user_id) values ($1)', [u!.id]);
  await db.query(`insert into consent_records(user_id, kind, version, granted, source) values ($1,'terms','2026-11',true,'seed'),($1,'privacy','2026-11',true,'seed')`, [u!.id]);
  return u!.id;
}

async function run(db: Db, actor: Actor, o: { startMs: number; km: number; pace?: number; city: keyof typeof CITIES; source?: 'gps_app' | 'manual'; now?: number; vehicle?: boolean; offline?: boolean }) {
  const pace = o.pace ?? 360;
  const pts = o.source === 'manual' ? undefined : synthTrace({ startMs: o.startMs, distanceM: o.km * 1000, paceSecPerKm: pace, ...CITIES[o.city], speedOverrideMps: o.vehicle ? 12 : undefined });
  const dur = o.vehicle ? (o.km * 1000) / 12 : o.km * pace;
  return submitActivity(db, actor, {
    clientId: uuid(), source: o.source ?? 'gps_app', startedAt: new Date(o.startMs).toISOString(), endedAt: new Date(o.startMs + dur * 1000 + 5000).toISOString(),
    distanceM: Math.round(o.km * 1000), movingS: Math.round(dur), elapsedS: Math.round(dur) + 5, recordedOffline: !!o.offline, points: pts, device: { platform: 'seed', appVersion: 'demo' },
  }, { now: new Date(o.now ?? o.startMs + dur * 1000 + 60_000) });
}

export async function seed(opts: { now?: number; log?: (s: string) => void } = {}) {
  const now = opts.now ?? Date.now();
  const log = opts.log ?? console.log;
  return tx('service', async (db) => {
    if (await one(db, 'select 1 from users limit 1')) throw new Error('Database already has users. Run `pnpm db:reset` to reseed.');

    for (const [code, caps] of Object.entries(MARKETS)) await db.query('insert into market_policies(market_code, version, capabilities, reason, effective_at) values ($1,1,$2,$3, now() - interval \'30 days\')', [code, JSON.stringify(caps), 'initial sandbox configuration (demo)']);

    // Staff (least privilege) ----------------------------------------------------------
    const adminId = await user(db, 'admin@milecrew.test', { name: 'Ops Admin', locale: 'en-GB', units: 'km', tz: 'Europe/London', country: 'GB', staff: true, demo: false });
    const reviewerId = await user(db, 'reviewer@milecrew.test', { name: 'Run Reviewer', locale: 'en-US', units: 'mi', tz: 'America/New_York', country: 'US', staff: true, demo: false });
    const hostUserId = await user(db, 'maya@milecrew.test', { name: 'Coach Maya', locale: 'en-GB', units: 'km', tz: 'Europe/London', country: 'GB', demo: true });
    const clubUserId = await user(db, 'southside@milecrew.test', { name: 'Southside Captain', locale: 'en-US', units: 'mi', tz: 'America/New_York', country: 'US', demo: true });

    const host = (slug: string, name: string, kind: string, city: string, canPublish: boolean, bio: string) =>
      one<{ id: string }>(db, 'insert into host_profiles(slug, name, kind, city, can_publish, approved_branding, bio) values ($1,$2,$3,$4,$5,true,$6) returning id', [slug, name, kind, city, canPublish, bio]).then((r) => r!.id);
    const maya = await host('maya-runs', 'Maya Runs (demo creator)', 'creator', 'London', true, 'Weekly miles for people who run once or twice a week. Demo host profile.');
    const southside = await host('southside-run-club', 'Southside Run Club (demo)', 'club', 'New York', false, 'Thursday night crew. Demo club profile.');
    const platform = await host('milecrew-weekly', 'MILECREW Weekly', 'platform', 'Everywhere', true, 'The public weekly challenge schedule.');

    await db.query(`insert into role_grants(user_id, role) values ($1,'admin'),($1,'finance'),($2,'reviewer')`, [adminId, reviewerId]);
    await db.query(`insert into role_grants(user_id, role, host_id) values ($1,'host',$2),($3,'host',$4)`, [hostUserId, maya, clubUserId, southside]);
    const admin = await loadActor(db, adminId);
    const reviewer = await loadActor(db, reviewerId);

    // Runners: three time zones, both unit systems, plus a German-language runner ------------------
    const ana = await user(db, 'ana@milecrew.test', { name: 'Ana', locale: 'en-GB', units: 'km', tz: 'Europe/London', country: 'GB', payout: 'GB' });
    const diego = await user(db, 'diego@milecrew.test', { name: 'Diego', locale: 'es-MX', units: 'km', tz: 'America/Mexico_City', country: 'MX' });
    const sam = await user(db, 'sam@milecrew.test', { name: 'Sam', locale: 'en-AU', units: 'mi', tz: 'Australia/Sydney', country: 'AU' });
    const lena = await user(db, 'lena@milecrew.test', { name: 'Lena', locale: 'de-DE', units: 'km', tz: 'Europe/Berlin', country: 'DE' });
    const A = async (id: string) => loadActor(db, id);

    await db.query(`insert into tracking_links(code, host_id, channel, label) values ('maya-shorts',$1,'shorts','Maya — YouTube Shorts'),('maya-tiktok',$1,'tiktok','Maya — TikTok'),('southside-ig',$2,'instagram','Southside — Instagram')`, [maya, southside]);

    const draft = async (input: any, extra: any = {}) => (await challenges.createDraft(db, admin, input, extra)).challenge;
    const tzL = 'Europe/London';

    // 1) Previous week (completed) --------------------------------------------------------
    const prev = await draft({ title: 'Maya’s Weekly Miles', brief: 'Pick a distance that fits your week. Run it any time before Sunday night.', hostId: maya, timeZone: tzL, startLocal: wall(now, tzL, -9, '06:00'), endLocal: wall(now, tzL, -3, '20:00'), goalOptionsM: [5000, 10000, 20000, 40000], acceptedSources: ['gps_app', 'manual'], graceMinutes: 1440 });
    await challenges.publish(db, admin, prev.id, 'seed: weekly schedule');
    const prevStart = prev.start_at.getTime();
    const rv = async (cid: string) => (await one<any>(db, 'select version from rule_versions where challenge_id=$1 order by version desc limit 1', [cid])).version;
    const goal = async (cid: string, m: number) => (await one<any>(db, 'select id from challenge_goal_options where challenge_id=$1 and distance_m=$2', [cid, m])).id;
    for (const [uid, m] of [[ana, 10000], [diego, 20000], [sam, 5000]] as const) await join(db, await A(uid), { challengeId: prev.id, goalOptionId: await goal(prev.id, m), acceptedRuleVersion: await rv(prev.id), attributionCode: uid === ana ? 'maya-shorts' : undefined }, { now: new Date(prevStart + H) });
    await run(db, await A(ana), { startMs: prevStart + 1 * D + 7 * H, km: 5.4, city: 'london' });
    await run(db, await A(ana), { startMs: prevStart + 3 * D + 18 * H, km: 6.1, city: 'london' });
    await run(db, await A(diego), { startMs: prevStart + 2 * D + 13 * H, km: 8.2, city: 'mexico' });
    await run(db, await A(sam), { startMs: prevStart + 4 * D + 21 * H, km: 5.3, pace: 400, city: 'sydney' });
    await advanceLifecycles(db, new Date(now));
    await finalizeChallenge(db, prev.id, { now: new Date(now) });

    // 2) This week's public creator challenge (active) ------------------------------------------
    const cur = await draft({ title: 'Maya’s Weekly Miles', brief: 'Pick a distance that fits your week. Run it any time before Sunday night.', hostId: maya, timeZone: tzL, startLocal: wall(now, tzL, -2, '06:00'), endLocal: wall(now, tzL, 4, '20:00'), goalOptionsM: [5000, 10000, 20000, 40000], acceptedSources: ['gps_app', 'manual', 'evidence'], graceMinutes: 1440 });
    await db.query('update challenges set series_key=$2, crew_id=$3 where id=$1', [cur.id, prev.series_key, prev.crew_id]);
    await challenges.publish(db, admin, cur.id, 'seed: weekly schedule');
    const curStart = cur.start_at.getTime();
    for (const [uid, m] of [[ana, 10000], [diego, 20000], [sam, 10000], [lena, 5000]] as const) await join(db, await A(uid), { challengeId: cur.id, goalOptionId: await goal(cur.id, m), acceptedRuleVersion: await rv(cur.id) }, { now: new Date(curStart + 2 * H) });
    // Ana: an accepted GPS run (recording) — 6.2 km of 10
    await run(db, await A(ana), { startMs: curStart + 1 * D + 1 * H, km: 6.2, city: 'london' });
    // Diego: a pending run (manual evidence upload → review queue)
    const pend = await submitActivity(db, await A(diego), { clientId: uuid(), source: 'evidence', startedAt: new Date(curStart + 1 * D + 14 * H).toISOString(), endedAt: new Date(curStart + 1 * D + 15 * H).toISOString(), distanceM: 9400, movingS: 3300, elapsedS: 3600, note: 'Treadmill at the gym — photo of the console', device: { platform: 'seed' } }, { now: new Date(curStart + 1 * D + 16 * H) });
    void pend;
    // Sam: a rejected run that is eligible for appeal (vehicle speed flagged → rejected by reviewer)
    const veh = await run(db, await A(sam), { startMs: curStart + 1 * D + 20 * H, km: 7.5, city: 'sydney', vehicle: true });
    await decideActivity(db, reviewer, veh.activity.id, 'reject', 'vehicle_speed', 'Sustained 43 km/h segment');
    // Lena: an approved run that already cleared her 5 km goal
    await run(db, await A(lena), { startMs: curStart + 1 * D + 6 * H, km: 5.6, pace: 330, city: 'berlin' });

    // 3) Next week's edition (scheduled) ----------------------------------------------------
    const nxt = await draft({ title: 'Maya’s Weekly Miles', brief: 'Same crew, fresh week. Pick a distance that fits.', hostId: maya, timeZone: tzL, startLocal: wall(now, tzL, 5, '06:00'), endLocal: wall(now, tzL, 11, '20:00'), goalOptionsM: [5000, 10000, 20000, 40000], acceptedSources: ['gps_app', 'manual'], graceMinutes: 1440 });
    await db.query('update challenges set series_key=$2, crew_id=$3 where id=$1', [nxt.id, prev.series_key, prev.crew_id]);
    await challenges.publish(db, admin, nxt.id, 'seed: weekly schedule');

    // 4) Private crew challenge with invite ------------------------------------------------
    const tzNY = 'America/New_York';
    const priv = await draft({ title: 'Southside Thursday Crew', brief: 'Our crew’s weekly total. Invite only.', hostId: southside, visibility: 'private', timeZone: tzNY, startLocal: wall(now, tzNY, -1, '00:00'), endLocal: wall(now, tzNY, 5, '21:00'), goalOptionsM: [8047, 16093, 32187], acceptedSources: ['gps_app', 'manual'] });
    await challenges.publish(db, admin, priv.id, 'seed: requested by club, approved by ops');
    await db.query(`insert into invites(code, challenge_id, crew_id, created_by, expires_at) values ('southside-thu', $1, $2, $3, $4)`, [priv.id, priv.crew_id, clubUserId, priv.end_at]);
    await db.query(`insert into invites(code, challenge_id, crew_id, created_by, expires_at) values ('southside-old', $1, $2, $3, now() - interval '1 day')`, [priv.id, priv.crew_id, clubUserId]);

    // 5) Public schedule challenge for everyone (platform) -------------------------------------
    const pub = await draft({ title: 'Global 10K Week', brief: 'One shared deadline, wherever you are. 10 km or more, your pace.', hostId: platform, timeZone: 'UTC', startLocal: wall(now, 'UTC', -1, '00:00'), endLocal: wall(now, 'UTC', 6, '00:00'), goalOptionsM: [5000, 10000], acceptedSources: ['gps_app', 'manual'] });
    await challenges.publish(db, admin, pub.id, 'seed: public schedule');

    // 6) Sponsor challenge (first finishers) -------------------------------------------------
    const sponsorOrg = (await one<any>(db, `insert into organizations(kind, name, url) values ('sponsor','Northline Socks (demo sponsor)', 'https://example.com') returning id`)).id;
    const sp = await draft({ title: 'Northline Sock Week (demo)', brief: 'Clear 15 km with in-app GPS. The first 20 eligible finishers get a sponsor perk (test codes).', hostId: platform, mode: 'sponsor', timeZone: tzL, startLocal: wall(now, tzL, -1, '06:00'), endLocal: wall(now, tzL, 5, '20:00'), goalOptionsM: [15000], acceptedSources: ['gps_app'] });
    const spc = await one<any>(db, `insert into campaigns(challenge_id, kind, sponsor_id, reward_description, allocation, quantity, starts_at, ends_at, status, is_test) values ($1,'sponsor',$2,'One pair of running socks (demo test code, no real goods)','first_finishers',20,$3,$4,'approved',true) returning id`, [sp.id, sponsorOrg, sp.start_at, sp.end_at]);
    void spc;
    await challenges.publish(db, admin, sp.id, 'seed: approved demo campaign');

    // 7) Cause challenge (capped) ---------------------------------------------------------------
    const causeSponsor = (await one<any>(db, `insert into organizations(kind, name) values ('sponsor','Kestrel Outdoor (demo sponsor)') returning id`)).id;
    const beneficiary = (await one<any>(db, `insert into organizations(kind, name, registration_ref) values ('beneficiary','Parkside Youth Running Trust (demo beneficiary)','DEMO-0000') returning id`)).id;
    const cz = await draft({ title: 'Miles for Parkside (demo)', brief: 'Every runner who clears their goal unlocks $2.00 from our demo sponsor for a youth running program, up to $200.', hostId: platform, mode: 'cause', timeZone: tzNY, startLocal: wall(now, tzNY, -1, '06:00'), endLocal: wall(now, tzNY, 5, '20:00'), goalOptionsM: [5000, 10000, 21097], acceptedSources: ['gps_app', 'manual'] });
    await db.query(`insert into campaigns(challenge_id, kind, sponsor_id, beneficiary_id, reward_description, allocation, rate_minor, cap_minor, currency, starts_at, ends_at, status, is_test) values ($1,'cause',$2,$3,'$2.00 to the beneficiary per finisher','guaranteed',200,20000,'USD',$4,$5,'approved',true)`, [cz.id, causeSponsor, beneficiary, cz.start_at, cz.end_at]);
    await challenges.publish(db, admin, cz.id, 'seed: approved demo campaign');

    // 8) Paid pool sandbox — worked fixture (12 × $10, 6 finish), ended and awaiting settlement ------
    const tzNYp = tzNY;
    const paid = await draft({ title: 'Stake Week (sandbox fixture)', brief: 'TEST MONEY. 12 runners, $10.00 entry, 15 km, 15% fee on forfeits.', hostId: platform, mode: 'paid', timeZone: tzNYp, startLocal: wall(now, tzNYp, -9, '06:00'), endLocal: wall(now, tzNYp, -2, '06:00'), goalOptionsM: [15000], acceptedSources: ['gps_app'], graceMinutes: 720, isTest: true }, { pool: { currency: 'USD', entryMinor: 1000, feeBps: 1500 } });
    await challenges.publish(db, admin, paid.id, 'seed: sandbox fixture');
    const pStart = paid.start_at.getTime();
    const stakers: string[] = [];
    for (let i = 1; i <= 12; i++) stakers.push(await user(db, `stake${i}@milecrew.test`, { name: `Stake Runner ${i}`, locale: 'en-US', units: 'mi', tz: tzNY, country: 'US', payout: i === 12 ? null : 'US' }));
    for (const [i, uid] of stakers.entries()) {
      const actor = await A(uid);
      const j = await join(db, actor, { challengeId: paid.id, goalOptionId: await goal(paid.id, 15000), acceptedRuleVersion: await rv(paid.id) }, { now: new Date(pStart + H) });
      const co = await createCheckout(db, actor, j.enrollment.id, { now: new Date(pStart + H) });
      const ev = buildSandboxEvent(co.intent.provider_ref, 'captured');
      await handleWebhook(db, ev.body, ev.signature);
      if (i < 6) {
        await run(db, actor, { startMs: pStart + 1 * D + i * H, km: 8.1, city: 'nyc' });
        await run(db, actor, { startMs: pStart + 3 * D + i * H, km: 7.4, city: 'nyc' });
      } else if (i < 9) await run(db, actor, { startMs: pStart + 2 * D + i * H, km: 9.6, city: 'nyc' });
    }
    await advanceLifecycles(db, new Date(now));

    // 9) Paid pool sandbox open for entry now (single goal) ---------------------------------------
    const paidOpen = await draft({ title: 'Stake Week (sandbox)', brief: 'TEST MONEY ONLY. $10.00 entry, 15 km with in-app GPS, 15% fee on forfeits.', hostId: platform, mode: 'paid', timeZone: tzNY, startLocal: wall(now, tzNY, -1, '06:00'), endLocal: wall(now, tzNY, 5, '20:00'), goalOptionsM: [15000], acceptedSources: ['gps_app'], graceMinutes: 720, isTest: true }, { pool: { currency: 'USD', entryMinor: 1000, feeBps: 1500 } });
    await challenges.publish(db, admin, paidOpen.id, 'seed: sandbox open pool');

    // Appeal-able rejected run already exists (Sam). Seed one open appeal from Diego's earlier duplicate.
    const dupBase = await run(db, await A(diego), { startMs: curStart + 2 * D + 12 * H, km: 4.0, city: 'mexico' });
    const dup = await submitActivity(db, await A(diego), { clientId: uuid(), source: 'manual', startedAt: new Date(curStart + 2 * D + 12 * H + 60_000).toISOString(), endedAt: new Date(curStart + 2 * D + 12 * H + 1400_000).toISOString(), distanceM: 4000, movingS: 1300, elapsedS: 1340 }, { now: new Date(curStart + 2 * D + 14 * H) });
    void dupBase;
    await openAppeal(db, await A(diego), { activityId: dup.activity.id, message: 'I logged this one twice by mistake — fine to leave it rejected.' });

    // Support + articles --------------------------------------------------------------------
    await db.query(`insert into support_cases(user_id, subject, body) values ($1,'Run didn’t count','My Tuesday run shows as not counted. It was a real run in Centennial Park.')`, [sam]);
    for (const a of ARTICLES) await db.query('insert into articles(slug, locale, kind, title, summary, body_md, status, indexable, verified_on) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [a.slug, a.locale ?? 'en', a.kind, a.title, a.summary, a.body, a.status, a.indexable, a.verifiedOn ?? null]);

    // Ensure demo/staff accounts are excluded from cohorts
    await db.query(`update product_events set is_internal=true where user_id in (select id from users where is_demo or is_staff or is_test)`);
    log(`Seeded. Public challenge: /c/${cur.slug} · private invite: /i/southside-thu · paid fixture: ${paid.slug}`);
    return { current: cur.slug, previous: prev.slug, next: nxt.slug, private: priv.slug, paidFixture: paid.id, paidOpen: paidOpen.slug, sponsor: sp.slug, cause: cz.slug, global: pub.slug, users: { ana, diego, sam, lena, adminId, reviewerId, hostUserId } };
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  (async () => {
    await migrate();
    await seed();
    await closePool();
  })().catch(async (e) => { console.error(e); await closePool(); process.exit(1); });
}
