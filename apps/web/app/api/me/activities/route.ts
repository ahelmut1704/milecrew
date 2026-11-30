import { auth, tx, activities } from '@milecrew/server';
import { handler } from '@/lib/api';
import { getActor } from '@/lib/session';
export const GET = handler(async () => {
  const actor = auth.requireActor(await getActor());
  return { activities: await tx(actor, (db) => activities.myActivities(db, actor)) };
});
