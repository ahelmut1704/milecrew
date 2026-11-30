import { auth, tx, one, notFound } from '@milecrew/server';
import { handler } from '@/lib/api';
import { getActor } from '@/lib/session';
import { shareToken } from '@/lib/share';
/** Owner-only: issue the share token for one of my enrollments (sharing is always an explicit action). */
export const GET = handler(async (_req, { params }) => {
  const actor = auth.requireActor(await getActor());
  const { id } = await params;
  const e = await tx(actor, (db) => one(db, 'select id from enrollments where id=$1 and user_id=$2', [id, actor.userId]));
  if (!e) throw notFound('Enrollment');
  return { token: shareToken(id) };
});
