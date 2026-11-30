import { auth, tx, membership, AppError } from '@milecrew/server';
import { handler, jsonBody } from '@/lib/api';
import { getActor } from '@/lib/session';
/** SANDBOX membership billing. */
export const POST = handler(async (req) => {
  const actor = auth.requireActor(await getActor());
  const b = await jsonBody(req, 2000);
  return tx('service', async (db) => {
    if (b.action === 'start') return membership.startMembership(db, actor, b.plan, { trial: !!b.trial });
    if (b.action === 'cancel') return membership.cancelMembership(db, actor, b.id);
    if (b.action === 'restore') return { memberships: await membership.restore(db, actor) };
    throw new AppError('invalid', 'Unknown action');
  });
});
