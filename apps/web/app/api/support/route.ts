import { tx, ops } from '@milecrew/server';
import { handler, jsonBody } from '@/lib/api';
import { getActor, clientIp } from '@/lib/session';
export const POST = handler(async (req) => {
  const actor = await getActor();
  const b = await jsonBody(req, 10_000);
  const ip = await clientIp();
  return tx('service', async (db) => {
    const { rateLimit } = await import('@milecrew/server/services/util');
    await rateLimit(db, `support:${ip}`, 5, 3600);
    return ops.openSupportCase(db, actor?.userId ?? null, String(b.subject ?? ''), String(b.body ?? ''));
  });
});
