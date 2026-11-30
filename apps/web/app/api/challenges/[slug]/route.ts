import { tx, views } from '@milecrew/server';
import { handler } from '@/lib/api';
import { getActor } from '@/lib/session';
export const GET = handler(async (req, { params }) => {
  const { slug } = await params;
  const actor = await getActor();
  const invite = new URL(req.url).searchParams.get('invite');
  return tx('service', (db) => views.publicChallenge(db, slug, { actor, inviteCode: invite }));
});
