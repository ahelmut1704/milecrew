import { auth, tx, payments } from '@milecrew/server';
import { handler, jsonBody } from '@/lib/api';
import { getActor } from '@/lib/session';
/** Financial mutation: runs as the service role after authenticating the runner; ownership + market checked inside. */
export const POST = handler(async (req) => {
  const actor = auth.requireActor(await getActor());
  const { enrollmentId } = await jsonBody(req, 2000);
  const r = await tx('service', (db) => payments.createCheckout(db, actor, enrollmentId));
  return { checkoutUrl: r.checkoutUrl, ref: r.intent.provider_ref, isTest: true };
});
