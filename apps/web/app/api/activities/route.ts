import { auth, tx, activities } from '@milecrew/server';
import { handler, jsonBody } from '@/lib/api';
import { getActor } from '@/lib/session';
/** Idempotent on clientId: the app retries freely after offline recording. */
export const POST = handler(async (req) => {
  const actor = auth.requireActor(await getActor());
  const body = await jsonBody(req, 4_000_000);
  return tx(actor, (db) => activities.submitActivity(db, actor, body));
});
