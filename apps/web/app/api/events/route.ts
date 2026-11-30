import { tx, events, one } from '@milecrew/server';
import { handler, jsonBody } from '@/lib/api';
import { getActor, anonId } from '@/lib/session';
import { AppError } from '@milecrew/server';

const CLIENT_EVENTS = new Set(['share_export', 'offline_sync_failed', 'landing_view']);
/** Client-reported events (allow-listed). Server-side events are recorded by services directly. */
export const POST = handler(async (req) => {
  const b = await jsonBody(req, 5000);
  if (!CLIENT_EVENTS.has(b.name)) throw new AppError('invalid', 'Unknown event');
  const actor = await getActor();
  const anon = (await anonId()) ?? b.anonId ?? null;
  return tx('service', async (db) => {
    const c = b.challengeSlug ? await one<any>(db, 'select id from challenges where slug=$1', [b.challengeSlug]) : null;
    const key = b.dedupeKey ? `client:${actor?.userId ?? anon}:${String(b.dedupeKey).slice(0, 80)}` : null;
    const ok = await events.track(db, { name: b.name, userId: actor?.userId ?? null, anonId: anon, challengeId: c?.id ?? null, props: b.props ?? {}, dedupeKey: key });
    return { recorded: ok };
  });
});
