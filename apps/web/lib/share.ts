import crypto from 'node:crypto';
import { env, tx, one } from '@milecrew/server';

/** Share tokens are created only when the runner explicitly shares. Signed; reveal nothing beyond the card. */
export const shareToken = (enrollmentId: string) => `${enrollmentId}.${crypto.createHmac('sha256', env.appSecret).update(`share:${enrollmentId}`).digest('base64url').slice(0, 16)}`;
export function verifyShareToken(token: string): string | null {
  const [id, sig] = token.split('.');
  if (!id || !sig) return null;
  const expected = shareToken(id).split('.')[1];
  return sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected)) ? id : null;
}

/** Aggregate-only share data: no route, no map, no health data, private challenges anonymized. */
export async function shareData(enrollmentId: string) {
  return tx('service', (db) => one<any>(db, `select e.id, e.goal_m, e.status, e.goal_reached_at, c.title, c.slug, c.visibility, c.mode, c.end_at, c.status c_status, h.name host, p.units, p.locale, p.display_name,
      coalesce((select sum(credited_m) from challenge_credits cc where cc.enrollment_id=e.id and cc.status='approved'),0)::int approved_m,
      (select count(*)::int from enrollments x where x.challenge_id=c.id and x.status in ('active','completed','missed')) crew_total,
      (select count(*)::int from enrollments x where x.challenge_id=c.id and (x.status='completed' or x.goal_reached_at is not null)) crew_done
    from enrollments e join challenges c on c.id=e.challenge_id join host_profiles h on h.id=c.host_id join profiles p on p.user_id=e.user_id where e.id=$1 and p.moderation_status <> 'suspended'`, [enrollmentId]));
}

let fontCache: ArrayBuffer | null = null;
export async function displayFont(): Promise<ArrayBuffer | null> {
  if (fontCache) return fontCache;
  try {
    const css = await (await fetch('https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62.5,900', { headers: { 'user-agent': 'Mozilla/4.0' } })).text();
    const url = css.match(/src:\s*url\(([^)]+)\)\s*format\('truetype'\)/)?.[1];
    if (!url) return null;
    fontCache = await (await fetch(url)).arrayBuffer();
    return fontCache;
  } catch { return null; }
}
