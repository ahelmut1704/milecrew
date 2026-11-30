import { auth, tx, challenges, events, one, notFound } from '@milecrew/server';
import { brand } from '@milecrew/core';
import { handler, jsonBody } from '@/lib/api';
import { getActor } from '@/lib/session';
export const POST = handler(async (req) => {
  const actor = auth.requireActor(await getActor());
  const { slug } = await jsonBody(req, 2000);
  return tx('service', async (db) => {
    const c = await one<any>(db, 'select id, visibility from challenges where slug=$1', [slug]);
    if (!c) throw notFound('Challenge');
    const { code } = await challenges.createInvite(db, actor, c.id);
    await events.track(db, { name: 'invite_sent', userId: actor.userId, challengeId: c.id, dedupeKey: `invite:${code}` });
    return { code, url: `${brand.webUrl}/i/${code}` };
  });
});
