import { auth, tx, enrollments, finalize } from '@milecrew/server';
import { handler } from '@/lib/api';
import { getActor } from '@/lib/session';
/** Everything the Today screen needs in one request. */
export const GET = handler(async () => {
  const actor = auth.requireActor(await getActor());
  return tx(actor, async (db) => ({ enrollments: await enrollments.myEnrollments(db, actor), rewards: await finalize.myRewards(db, actor), serverTime: new Date().toISOString() }));
});
