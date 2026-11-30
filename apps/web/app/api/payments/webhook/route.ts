import { tx, payments } from '@milecrew/server';
import { handler } from '@/lib/api';
/** Provider webhook. Signature verified over the raw body; event ids persisted so retries are no-ops. */
export const POST = handler(async (req) => {
  const raw = await req.text();
  if (raw.length > 100_000) return new Response('too large', { status: 413 });
  return tx('service', (db) => payments.handleWebhook(db, raw, req.headers.get('fakepay-signature')));
});
