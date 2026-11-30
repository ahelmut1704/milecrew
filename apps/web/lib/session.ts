import { cookies, headers } from 'next/headers';
import { auth, type Actor } from '@milecrew/server';
import crypto from 'node:crypto';

export const SESSION_COOKIE = 'mc_session';
export const ANON_COOKIE = 'mc_anon';

/** Actor from the session cookie (web) or Authorization: Bearer (mobile). */
export async function getActor(): Promise<Actor | null> {
  const h = await headers();
  const bearer = h.get('authorization')?.replace(/^Bearer\s+/i, '');
  const c = await cookies();
  return auth.actorFromToken(bearer || c.get(SESSION_COOKIE)?.value);
}

export async function getToken(): Promise<string | null> {
  const h = await headers();
  const bearer = h.get('authorization')?.replace(/^Bearer\s+/i, '');
  return bearer || (await cookies()).get(SESSION_COOKIE)?.value || null;
}

/** First-party anonymous device id, used only to link pre-signup attribution to the account. */
export async function anonId(): Promise<string | null> {
  return (await cookies()).get(ANON_COOKIE)?.value ?? null;
}
export const newAnonId = () => crypto.randomBytes(12).toString('base64url');

export async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get('x-forwarded-for')?.split(',')[0] ?? h.get('x-real-ip') ?? 'local').trim();
}

export async function viewerPrefs(actor: Actor | null): Promise<{ locale: string; units: 'km' | 'mi'; timeZone: string | null }> {
  const h = await headers();
  const c = await cookies();
  const acceptLang = h.get('accept-language')?.split(',')[0] ?? 'en-US';
  if (actor) {
    const { tx, one } = await import('@milecrew/server');
    const p = await tx('service', (db) => one<any>(db, 'select locale, units, time_zone from profiles where user_id=$1', [actor.userId]));
    if (p) return { locale: p.locale, units: p.units, timeZone: p.time_zone };
  }
  const units = (c.get('mc_units')?.value as 'km' | 'mi') ?? (/-(US|GB|LR|MM)$/i.test(acceptLang) ? 'mi' : 'km');
  return { locale: acceptLang, units, timeZone: c.get('mc_tz')?.value ?? null };
}
