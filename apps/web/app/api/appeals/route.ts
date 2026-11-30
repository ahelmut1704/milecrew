import { auth, tx, activities } from '@milecrew/server';
import { handler, jsonBody } from '@/lib/api';
import { getActor } from '@/lib/session';
export const POST = handler(async (req) => {
  const actor = auth.requireActor(await getActor());
  const body = await jsonBody(req, 10_000);
  return tx(actor, (db) => activities.openAppeal(db, actor, body));
});
