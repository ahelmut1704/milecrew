import { brand } from '@milecrew/core';
import { tx, payments, AppError, env } from '@milecrew/server';
import { handler, jsonBody } from '@/lib/api';
/**
 * SANDBOX ONLY — stands in for the provider's hosted page. It sends a signed webhook to our own webhook endpoint
 * (server-to-server), exactly like a real provider would. Disabled in production.
 */
export const POST = handler(async (req) => {
  if (!env.sandboxPayments) throw new AppError('forbidden', 'Sandbox disabled');
  const { ref, outcome } = await jsonBody(req, 2000);
  if (!['captured', 'failed', 'expired'].includes(outcome)) throw new AppError('invalid', 'bad outcome');
  const intent = await tx('service', (db) => payments.intentByRef(db, ref));
  if (!intent) throw new AppError('not_found', 'Unknown checkout');
  const ev = payments.buildSandboxEvent(ref, outcome);
  const base = process.env.INTERNAL_WEB_URL ?? brand.webUrl;
  const r = await fetch(`${base}/api/payments/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'fakepay-signature': ev.signature }, body: ev.body }).catch(() => null);
  if (!r?.ok) {
    // local fallback when the server can't reach itself by URL
    await tx('service', (db) => payments.handleWebhook(db, ev.body, ev.signature));
  }
  return { sent: true, slug: intent.slug };
});
