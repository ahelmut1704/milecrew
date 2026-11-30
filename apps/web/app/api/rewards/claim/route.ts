import { auth, tx, finalize } from '@milecrew/server';
import { handler, jsonBody } from '@/lib/api';
import { getActor } from '@/lib/session';
export const POST = handler(async (req) => {
  const actor = auth.requireActor(await getActor());
  const { fulfillmentId } = await jsonBody(req, 2000);
  return tx('service', (db) => finalize.claimReward(db, actor, fulfillmentId));
});
