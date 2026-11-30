import { brand, renderEmail, type EmailTemplate } from '@milecrew/core';
import { type Db, many, one, tx } from '../db/pool';
import { env } from '../env';

export type Kind = 'auth' | 'transactional' | 'reminder' | 'marketing' | 'ops';

/**
 * Enqueue a message. Idempotent on dedupeKey: retried enqueues never send twice.
 * Reminders and marketing respect preferences and quiet hours; transactional notices are sent regardless of
 * marketing preference but still never duplicated.
 */
export async function enqueue(db: Db, m: { userId: string | null; to?: string | null; template: EmailTemplate; kind: Kind; dedupeKey: string; vars: Record<string, string | number>; link?: string | null; scheduledFor?: Date; lang?: string }) {
  let lang = m.lang ?? 'en';
  let to = m.to ?? null;
  if (m.userId) {
    const u = await one<{ email: string | null; locale: string; deleted_at: Date | null; reminders: boolean | null; marketing: boolean | null }>(db,
      `select u.email, p.locale, u.deleted_at, np.reminders, np.marketing from users u left join profiles p on p.user_id=u.id left join notification_preferences np on np.user_id=u.id where u.id=$1`, [m.userId]);
    if (!u || u.deleted_at) return null;
    lang = u.locale ?? 'en';
    to = to ?? u.email;
    if (m.kind === 'reminder' && u.reminders === false) return suppress(db, m, 'preference');
    if (m.kind === 'marketing' && u.marketing !== true) return suppress(db, m, 'no_marketing_consent');
  }
  const { subject, body } = renderEmail(lang, m.template, { brand: brand.name, ...m.vars });
  const r = await one<{ id: string }>(db, `insert into message_deliveries(user_id, to_address, template, kind, dedupe_key, subject, body, link, scheduled_for)
    values ($1,$2,$3,$4,$5,$6,$7,$8,coalesce($9, now())) on conflict (dedupe_key) do nothing returning id`,
  [m.userId, to, m.template, m.kind, m.dedupeKey, subject, body, m.link ?? null, m.scheduledFor ?? null]);
  return r?.id ?? null;
}

async function suppress(db: Db, m: { userId: string | null; template: string; kind: Kind; dedupeKey: string }, reason: string) {
  await db.query(`insert into message_deliveries(user_id, template, kind, dedupe_key, status, last_error) values ($1,$2,$3,$4,'suppressed',$5) on conflict (dedupe_key) do nothing`, [m.userId, m.template, m.kind, m.dedupeKey, reason]);
  return null;
}

/** Local hour for a user's current time zone; used for quiet hours. */
function localHour(tz: string, at: Date): number {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }).format(at)) % 24;
}
export function inQuietHours(hour: number, start: number, end: number) {
  return start === end ? false : start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

export type Transport = (msg: { to: string; subject: string; body: string; link: string | null }) => Promise<void>;
let transport: Transport = async (msg) => {
  if (env.mailTransport === 'outbox') {
    if (process.env.NODE_ENV !== 'test') console.log(`[mail:outbox] to=${msg.to.replace(/(.).+@/, '$1***@')} subject="${msg.subject}"`);
    return;
  }
  throw new Error('SMTP transport not configured (set MAIL_TRANSPORT=outbox for local)');
};
export function setTransport(t: Transport) { transport = t; }

const MAX_ATTEMPTS = 5;

/** Dispatch due messages. Safe to run concurrently (SKIP LOCKED). Failed sends retry with backoff. */
export async function dispatchDue(limit = 50, now = new Date()) {
  return tx('service', async (db) => {
    const due = await many<any>(db, `select d.*, p.time_zone, np.quiet_start_hour, np.quiet_end_hour
      from message_deliveries d left join profiles p on p.user_id=d.user_id left join notification_preferences np on np.user_id=d.user_id
      where d.status='queued' and d.scheduled_for <= $1 order by d.scheduled_for limit $2 for update of d skip locked`, [now, limit]);
    let sent = 0, failed = 0, deferred = 0;
    for (const d of due) {
      if ((d.kind === 'reminder' || d.kind === 'marketing') && d.time_zone && d.quiet_start_hour != null) {
        const h = localHour(d.time_zone, now);
        if (inQuietHours(h, d.quiet_start_hour, d.quiet_end_hour)) {
          const hoursUntil = (d.quiet_end_hour - h + 24) % 24 || 24;
          await db.query(`update message_deliveries set scheduled_for = date_trunc('hour', $2::timestamptz) + make_interval(hours => $3) where id=$1`, [d.id, now, hoursUntil]);
          deferred++;
          continue;
        }
      }
      if (!d.to_address) {
        await db.query(`update message_deliveries set status='suppressed', last_error='no_address' where id=$1`, [d.id]);
        continue;
      }
      try {
        await transport({ to: d.to_address, subject: d.subject, body: d.body, link: d.link });
        // Keep the auth code body for the local outbox only; clear recipient for non-auth mail after send (minimization)
        await db.query(`update message_deliveries set status='sent', sent_at=now(), attempts=attempts+1, to_address = case when kind='auth' then to_address else null end where id=$1`, [d.id]);
        sent++;
      } catch (e) {
        const attempts = d.attempts + 1;
        const final = attempts >= MAX_ATTEMPTS;
        await db.query(`update message_deliveries set attempts=$2, last_error=$3, status=$4, scheduled_for = now() + make_interval(secs => $5) where id=$1`, [d.id, attempts, String((e as Error).message).slice(0, 300), final ? 'failed' : 'queued', 2 ** attempts * 30]);
        failed++;
      }
    }
    return { sent, failed, deferred, considered: due.length };
  });
}
