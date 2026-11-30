import { requestCodeSchema, verifyCodeSchema, supportedLanguage, deviceTimeZone } from '@milecrew/core';
import crypto from 'node:crypto';
import { type Actor, type Db, type Role, many, one, tx } from '../db/pool';
import { AppError } from '../errors';
import { enqueue } from './notifications';
import { hmac, rateLimit, randomToken, sha256 } from './util';
import { track } from './events';

const CODE_TTL_MIN = 10;
const SESSION_DAYS = 60;

/** Step 1: email a 6-digit code. Rate-limited per email and per IP. Never reveals whether an account exists. */
export async function requestCode(input: unknown, ip = 'unknown') {
  const { email, locale } = requestCodeSchema.parse(input);
  return tx('service', async (db) => {
    await rateLimit(db, `code:email:${sha256(email)}`, 5, 900);
    await rateLimit(db, `code:ip:${ip}`, 30, 900);
    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    await db.query('insert into auth_codes(email, code_hash, expires_at) values ($1,$2, now() + make_interval(mins => $3))', [email, hmac(`${email}:${code}`), CODE_TTL_MIN]);
    const existing = await one<{ id: string }>(db, 'select id from users where email=$1', [email]);
    await enqueue(db, { userId: existing?.id ?? null, to: email, template: 'auth_code', kind: 'auth', dedupeKey: `auth:${randomToken(12)}`, vars: { code }, lang: locale });
    return { sent: true };
  });
}

/**
 * Step 2: verify the code and create a session. First verification creates the account (signup) with
 * device defaults for language, time zone and units — all editable, none used for eligibility.
 */
export async function verifyCode(input: unknown, ctx: { ip?: string; locale?: string; timeZone?: string; units?: 'km' | 'mi' } = {}) {
  const { email, code, deviceLabel, anonId } = verifyCodeSchema.parse(input);
  return tx('service', async (db) => {
    await rateLimit(db, `verify:email:${sha256(email)}`, 10, 900);
    const row = await one<{ id: string; code_hash: string; attempts: number }>(db,
      `select id, code_hash, attempts from auth_codes where email=$1 and consumed_at is null and expires_at > now() order by created_at desc limit 1 for update`, [email]);
    if (!row || row.attempts >= 5) throw new AppError('invalid', 'Code expired. Request a new one.');
    if (row.code_hash !== hmac(`${email}:${code}`)) {
      await db.query('update auth_codes set attempts = attempts + 1 where id=$1', [row.id]);
      throw new AppError('invalid', 'That code didn’t work.');
    }
    await db.query('update auth_codes set consumed_at = now() where id=$1', [row.id]);
    let user = await one<{ id: string }>(db, 'select id from users where email=$1 and deleted_at is null', [email]);
    let isNew = false;
    if (!user) {
      user = await one<{ id: string }>(db, 'insert into users(email) values ($1) returning id', [email]);
      isNew = true;
      const locale = ctx.locale ?? 'en';
      const units = ctx.units ?? (/-(US|GB|LR|MM)$/i.test(locale) ? 'mi' : 'km');
      await db.query('insert into profiles(user_id, display_name, locale, units, time_zone) values ($1,$2,$3,$4,$5)', [user!.id, email.split('@')[0].slice(0, 40), locale, units, ctx.timeZone ?? deviceTimeZone()]);
      await db.query('insert into notification_preferences(user_id) values ($1)', [user!.id]);
      await db.query(`insert into consent_records(user_id, kind, version, granted, source) values ($1,'terms','2026-11',true,'signup'),($1,'privacy','2026-11',true,'signup')`, [user!.id]);
    }
    // Link pre-signup attribution touches (first-party, same device) to the account
    if (anonId) await db.query('update attribution_touches set user_id=$1 where anon_id=$2 and user_id is null and expires_at > now()', [user!.id, anonId]);
    if (isNew) await track(db, { name: 'signup', userId: user!.id, anonId, dedupeKey: `signup:${user!.id}`, props: { locale: supportedLanguage(ctx.locale) } });
    const token = randomToken(32);
    await db.query(`insert into sessions(user_id, token_hash, device_label, expires_at) values ($1,$2,$3, now() + make_interval(days => $4))`, [user!.id, sha256(token), deviceLabel ?? null, SESSION_DAYS]);
    return { token, userId: user!.id, isNew };
  });
}

export async function actorFromToken(token: string | null | undefined): Promise<Actor | null> {
  if (!token || token.length < 20) return null;
  return tx('service', async (db) => {
    const s = await one<{ user_id: string; is_staff: boolean }>(db, `select s.user_id, u.is_staff from sessions s join users u on u.id=s.user_id
      where s.token_hash=$1 and s.revoked_at is null and s.expires_at > now() and u.deleted_at is null`, [sha256(token)]);
    if (!s) return null;
    await db.query('update sessions set last_seen_at=now() where token_hash=$1 and last_seen_at < now() - interval \'5 minutes\'', [sha256(token)]);
    return loadActor(db, s.user_id, s.is_staff);
  });
}

export async function loadActor(db: Db, userId: string, isStaff?: boolean): Promise<Actor> {
  const grants = await many<{ role: Role; host_id: string | null }>(db, 'select role, host_id from role_grants where user_id=$1 and revoked_at is null', [userId]);
  if (isStaff === undefined) isStaff = !!(await one<{ is_staff: boolean }>(db, 'select is_staff from users where id=$1', [userId]))?.is_staff;
  return { userId, roles: [...new Set(grants.map((g) => g.role))], hostIds: grants.filter((g) => g.role === 'host' && g.host_id).map((g) => g.host_id!), isStaff };
}

export async function signOut(token: string) {
  await tx('service', (db) => db.query('update sessions set revoked_at=now() where token_hash=$1', [sha256(token)]));
}

export function requireActor(a: Actor | null): Actor {
  if (!a) throw new AppError('unauthenticated', 'Sign in to continue');
  return a;
}
export function requireRole(a: Actor | null, ...roles: Role[]): Actor {
  const actor = requireActor(a);
  if (actor.roles.includes('admin') || roles.some((r) => actor.roles.includes(r))) return actor;
  throw new AppError('forbidden', `Requires role: ${roles.join(' or ')}`);
}
export const primaryRole = (a: Actor) => (a.roles.includes('admin') ? 'admin' : a.roles[0] ?? 'runner');

/** Dev-only helper for local testing and E2E: read the latest code from the outbox. */
export async function devLatestCode(email: string): Promise<string | null> {
  const r = await tx('service', (db) => one<{ body: string }>(db, `select body from message_deliveries where template='auth_code' and to_address=$1 order by created_at desc limit 1`, [email.toLowerCase()]));
  return r?.body.match(/\b(\d{6})\b/)?.[1] ?? null;
}
