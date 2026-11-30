import { auth, tx, privacy } from '@milecrew/server';
import { handler } from '@/lib/api';
import { getActor } from '@/lib/session';
export const GET = handler(async () => {
  const actor = auth.requireActor(await getActor());
  const data = await tx(actor, (db) => privacy.exportData(db, actor));
  return new Response(JSON.stringify(data, null, 2), { headers: { 'content-type': 'application/json', 'content-disposition': 'attachment; filename="my-data.json"', 'cache-control': 'no-store' } });
});
