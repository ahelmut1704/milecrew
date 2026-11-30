import { expect, type APIRequestContext, type Page } from '@playwright/test';
import pg from 'pg';
export const db = async <T = any>(sql: string, params: unknown[] = []): Promise<T[]> => {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL ?? 'postgres://milecrew:milecrew@localhost:5432/milecrew' });
  await c.connect();
  try { return (await c.query(sql, params)).rows as T[]; } finally { await c.end(); }
};
export async function apiSignIn(req: APIRequestContext, email: string) {
  expect((await req.post('/api/auth/request-code', { data: { email } })).ok()).toBeTruthy();
  const { code } = await (await req.get(`/api/dev/latest-code?email=${encodeURIComponent(email)}`)).json();
  const r = await req.post('/api/auth/verify', { data: { email, code, timeZone: 'Europe/London', locale: 'en-GB' } });
  expect(r.ok()).toBeTruthy();
  return (await r.json()).token as string;
}
export const slugOf = async (title: string, status?: string) => (await db<{ slug: string }>(`select slug from challenges where title=$1 ${status ? `and status='${status}'` : ''} order by start_at`, [title]))[0].slug;
export function gpsBody(startMs: number, km: number) {
  const pts = []; const speed = 1000 / 360; const n = Math.ceil((km * 1000) / (speed * 5));
  for (let i = 0; i <= n; i++) { const a = (i * speed * 5) / 400; pts.push({ t: startMs + i * 5000, lat: 51.53 + (400 * Math.sin(a)) / 111320, lng: -0.12 + (400 * (1 - Math.cos(a))) / (111320 * 0.62), acc: 6 }); }
  return { clientId: crypto.randomUUID(), source: 'gps_app', startedAt: new Date(startMs).toISOString(), endedAt: new Date(pts[pts.length - 1].t + 1000).toISOString(), distanceM: km * 1000, movingS: Math.round(km * 360), elapsedS: Math.round(km * 360) + 1, points: pts };
}
export const shot = (page: Page, name: string) => page.screenshot({ path: `../../docs/screenshots/${name}.png`, fullPage: true });
