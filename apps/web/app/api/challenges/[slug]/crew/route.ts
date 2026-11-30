import { auth, tx, views, one, notFound } from '@milecrew/server';
import { handler } from '@/lib/api';
import { getActor } from '@/lib/session';
export const GET = handler(async (_req, { params }) => {
  const { slug } = await params;
  const actor = auth.requireActor(await getActor());
  return tx(actor, async (db) => {
    const c = await one<any>(db, 'select id from challenges where slug=$1', [slug]);
    if (!c) throw notFound('Challenge');
    return { crew: await views.crewProgress(db, actor, c.id) };
  });
});
