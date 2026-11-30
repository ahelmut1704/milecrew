import crypto from 'node:crypto';
import pg from 'pg';
import { migrate } from '../src/db/migrate';
import { seed } from '../src/seed/seed';
import { tx, one, type Actor, type Db } from '../src/db/pool';
import { loadActor } from '../src/services/auth';
import { synthTrace, CITIES } from '../src/seed/gps';

export const NOW = Date.now();
export async function resetDb() {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  await c.query('drop schema public cascade; create schema public; grant all on schema public to public;');
  await c.end();
  await migrate(process.env.DATABASE_URL, () => {});
  return seed({ now: NOW, log: () => {} });
}
export const actorByEmail = (email: string) => tx('service', async (db) => { const u = await one<any>(db, 'select id from users where email=$1', [email]); return loadActor(db, u.id); });
export const svc = <T>(fn: (db: Db) => Promise<T>) => tx('service', fn);
export const as = <T>(a: Actor, fn: (db: Db) => Promise<T>) => tx(a, fn);
export const uuid = () => crypto.randomUUID();
export function gpsRun(startMs: number, km: number, city: keyof typeof CITIES = 'london', paceSecPerKm = 360) {
  const points = synthTrace({ startMs, distanceM: km * 1000, paceSecPerKm, ...CITIES[city] });
  const dur = Math.round(km * paceSecPerKm);
  return { clientId: uuid(), source: 'gps_app' as const, startedAt: new Date(startMs).toISOString(), endedAt: new Date(points[points.length - 1].t + 1000).toISOString(), distanceM: km * 1000, movingS: dur, elapsedS: dur + 1, points, recordedOffline: false };
}
export const challengeBySlug = (slug: string) => svc((db) => one<any>(db, 'select * from challenges where slug=$1', [slug]));
