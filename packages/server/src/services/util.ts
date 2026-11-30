import crypto from 'node:crypto';
import { env } from '../env';
import { type Db, one } from '../db/pool';
import { AppError } from '../errors';

export const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
export const hmac = (s: string, secret = env.appSecret) => crypto.createHmac('sha256', secret).update(s).digest('hex');
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
export const randomCode = (len = 8) => {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from(crypto.randomBytes(len), (b) => alphabet[b % alphabet.length]).join('');
};
export const safeEqual = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Append-only audit record for every privileged change. */
export async function audit(db: Db, a: { actorId: string | null; actorRole?: string; action: string; entityType: string; entityId: string; reason: string; before?: unknown; after?: unknown }) {
  if (!a.reason || a.reason.trim().length < 3) throw new AppError('invalid', 'A reason is required for privileged changes');
  await db.query('insert into audit_log(actor_id, actor_role, action, entity_type, entity_id, reason, before, after) values ($1,$2,$3,$4,$5,$6,$7,$8)', [
    a.actorId, a.actorRole ?? null, a.action, a.entityType, a.entityId, a.reason, a.before === undefined ? null : JSON.stringify(a.before), a.after === undefined ? null : JSON.stringify(a.after),
  ]);
}

/** Fixed-window rate limiter stored in Postgres (works across instances). */
export async function rateLimit(db: Db, key: string, limit: number, windowSec: number) {
  const r = await one<{ count: number }>(db, `
    insert into rate_limits(key, window_start, count) values ($1, now(), 1)
    on conflict (key) do update set
      count = case when rate_limits.window_start < now() - make_interval(secs => $2) then 1 else rate_limits.count + 1 end,
      window_start = case when rate_limits.window_start < now() - make_interval(secs => $2) then now() else rate_limits.window_start end
    returning count`, [key, windowSec]);
  if (r && r.count > limit) throw new AppError('rate_limited', 'Too many requests. Try again shortly.');
}

export function slugify(s: string): string {
  return s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
}
