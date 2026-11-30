import crypto from 'node:crypto';
import { assertTransition, paymentTransitions, type PaymentStatus } from '@milecrew/core';
import { type Actor, type Db, one, many } from '../db/pool';
import { env } from '../env';
import { AppError, notFound } from '../errors';
import { acct, post } from './ledger';
import { decideForUser } from './markets';
import { enqueue } from './notifications';
import { track } from './events';
import { randomToken } from './util';

/**
 * FakePay — the sandbox payment provider. It behaves like a real provider: hosted checkout, asynchronous signed
 * webhooks, duplicate deliveries. A browser redirect never establishes payment success; only a verified webhook does.
 * A real provider adapter would implement the same three functions (createCheckout, verifyWebhook, refund).
 */
export const PROVIDER = 'fakepay';
const CHECKOUT_TTL_MIN = 30;

export function signWebhook(body: string, secret = env.fakepaySecret, ts = Math.floor(Date.now() / 1000)) {
  const sig = crypto.createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex');
  return `t=${ts},v1=${sig}`;
}
export function verifyWebhookSignature(body: string, header: string | null, secret = env.fakepaySecret, toleranceSec = 300): boolean {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=') as [string, string]));
  const ts = Number(parts.t);
  if (!ts || Math.abs(Date.now() / 1000 - ts) > toleranceSec) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex');
  return !!parts.v1 && parts.v1.length === expected.length && crypto.timingSafeEqual(Buffer.from(parts.v1), Buffer.from(expected));
}

/**
 * Create (or reuse) a checkout for a registered paid enrollment. Market is re-checked at this financial checkpoint.
 * Financial mutation: callers run this under the service role after authenticating `actor`; ownership is checked here.
 */
export async function createCheckout(db: Db, actor: Actor, enrollmentId: string, opts: { now?: Date } = {}) {
  const e = await one<any>(db, `select e.*, c.slug, c.title, c.enroll_until, p.currency, p.entry_minor, p.environment from enrollments e join challenges c on c.id=e.challenge_id join paid_pools p on p.challenge_id=c.id where e.id=$1 and e.user_id=$2`, [enrollmentId, actor.userId]);
  if (!e) throw notFound('Paid enrollment');
  if (e.status !== 'registered') throw new AppError('conflict', 'This entry is already paid or closed');
  if ((opts.now ?? new Date()) >= e.enroll_until) throw new AppError('closed', 'Entry is closed');
  const d = await decideForUser(db, actor.userId, 'paid_entry', { currency: e.currency });
  if (!d.allowed) throw new AppError('unavailable_in_market', 'Paid entry isn’t available in your country', { reason: d.reason });
  if (e.environment === 'live' && !env.liveMoneyEnabled) throw new AppError('unavailable_in_market', 'Live money is disabled');
  const open = await one<any>(db, `select * from payment_intents where enrollment_id=$1`, [enrollmentId]);
  if (open && open.status === 'created' && open.checkout_expires_at > new Date()) return { intent: open, checkoutUrl: `/sandbox/checkout/${open.provider_ref}` };
  if (open && ['captured', 'authorized'].includes(open.status)) throw new AppError('conflict', 'Already paid');
  if (open) await db.query('delete from payment_intents where id=$1 and status in (\'failed\',\'expired\',\'cancelled\')', [open.id]);
  const ref = `fp_${randomToken(12)}`;
  const intent = await one<any>(db, `insert into payment_intents(enrollment_id, provider, provider_ref, amount_minor, currency, checkout_expires_at, is_test)
    values ($1,$2,$3,$4,$5, now() + make_interval(mins => $6), true) returning *`, [enrollmentId, PROVIDER, ref, e.entry_minor, e.currency, CHECKOUT_TTL_MIN]);
  return { intent, checkoutUrl: `/sandbox/checkout/${ref}` };
}

/** Webhook handler: verify signature, persist event id (dedupe), apply state transition once. */
export async function handleWebhook(db: Db, rawBody: string, signature: string | null) {
  const valid = verifyWebhookSignature(rawBody, signature);
  let evt: any;
  try { evt = JSON.parse(rawBody); } catch { throw new AppError('invalid', 'Malformed payload'); }
  if (!evt?.id || !evt?.type) throw new AppError('invalid', 'Malformed event');
  const ins = await one<{ id: string }>(db, `insert into payment_events(provider, event_id, type, provider_ref, payload, signature_valid) values ($1,$2,$3,$4,$5,$6) on conflict (provider, event_id) do nothing returning id`,
    [PROVIDER, evt.id, evt.type, evt.data?.ref ?? null, rawBody, valid]);
  if (!valid) throw new AppError('forbidden', 'Invalid signature');
  if (!ins) return { duplicate: true };
  const intent = await one<any>(db, 'select * from payment_intents where provider_ref=$1 for update', [evt.data?.ref]);
  if (!intent) throw notFound('Payment');
  const map: Record<string, PaymentStatus> = { 'payment.captured': 'captured', 'payment.failed': 'failed', 'checkout.expired': 'expired', 'payment.refunded': 'refunded' };
  const to = map[evt.type];
  if (!to) return { ignored: evt.type };
  if (intent.status === to) return { noop: true };
  assertTransition('payment', paymentTransitions, intent.status, to);
  await db.query('update payment_intents set status=$2, updated_at=now() where id=$1', [intent.id, to]);
  const e = await one<any>(db, 'select e.*, c.title, c.slug, c.status c_status, c.enroll_until from enrollments e join challenges c on c.id=e.challenge_id where e.id=$1', [intent.enrollment_id]);
  if (to === 'captured') {
    await post(db, { kind: 'capture', idempotencyKey: `capture:${intent.id}`, challengeId: e.challenge_id, isTest: intent.is_test, memo: `entry ${intent.provider_ref}`, postings: [
      { account: acct.clearing, amountMinor: intent.amount_minor, currency: intent.currency },
      { account: acct.pool(e.challenge_id), amountMinor: -intent.amount_minor, currency: intent.currency, userId: e.user_id },
    ] });
    // Financial checkpoint: if the market closed or the challenge closed/cancelled meanwhile, refund instead of entering
    const d = await decideForUser(db, e.user_id, 'paid_entry', { currency: intent.currency });
    if (!d.allowed || e.status !== 'registered' || !['published', 'active'].includes(e.c_status)) {
      await refundIntent(db, intent.id, d.allowed ? 'entry_no_longer_open' : 'market_unavailable_at_capture');
      return { refunded: true };
    }
    await db.query(`update enrollments set status='active' where id=$1 and status='registered'`, [e.id]);
    await track(db, { name: 'paid_entry_captured', userId: e.user_id, challengeId: e.challenge_id, dedupeKey: `captured:${intent.id}` });
  } else if (to === 'failed' || to === 'expired') {
    await enqueue(db, { userId: e.user_id, template: 'payment_failed', kind: 'transactional', dedupeKey: `payfail:${intent.id}`, link: `/c/${e.slug}`, vars: { challenge: e.title } });
  }
  await db.query('update payment_events set processed_at=now() where provider=$1 and event_id=$2', [PROVIDER, evt.id]);
  return { status: to };
}

/** Refund a captured entry back to the provider (cancellation, market closure, nobody finished). Idempotent. */
export async function refundIntent(db: Db, intentId: string, reason: string) {
  const intent = await one<any>(db, 'select p.*, e.challenge_id, e.user_id from payment_intents p join enrollments e on e.id=p.enrollment_id where p.id=$1 for update', [intentId]);
  if (!intent) throw notFound('Payment');
  if (intent.status === 'refunded') return { replay: true };
  if (intent.status !== 'captured') {
    if (['created', 'authorized'].includes(intent.status)) await db.query(`update payment_intents set status='cancelled', updated_at=now() where id=$1`, [intentId]);
    return { cancelled: true };
  }
  await post(db, { kind: 'refund', idempotencyKey: `refund:${intent.id}`, challengeId: intent.challenge_id, isTest: intent.is_test, memo: reason, postings: [
    { account: acct.pool(intent.challenge_id), amountMinor: intent.amount_minor, currency: intent.currency, userId: intent.user_id },
    { account: acct.clearing, amountMinor: -intent.amount_minor, currency: intent.currency },
  ] });
  await db.query(`update payment_intents set status='refunded', updated_at=now() where id=$1`, [intentId]);
  await db.query(`update enrollments set status='cancelled', status_reason=$2 where id=$1 and status in ('registered','active')`, [intent.enrollment_id, reason]);
  return { refunded: true };
}

/** Sandbox-only: what the FakePay hosted page does when the tester clicks a button. Sends a signed webhook. */
export function buildSandboxEvent(ref: string, outcome: 'captured' | 'failed' | 'expired') {
  const type = outcome === 'captured' ? 'payment.captured' : outcome === 'failed' ? 'payment.failed' : 'checkout.expired';
  const body = JSON.stringify({ id: `evt_${randomToken(10)}`, type, data: { ref }, test: true });
  return { body, signature: signWebhook(body) };
}

export async function expireStaleCheckouts(db: Db) {
  const rows = await many<any>(db, `select provider_ref from payment_intents where status='created' and checkout_expires_at < now() limit 100`);
  for (const r of rows) {
    const { body, signature } = buildSandboxEvent(r.provider_ref, 'expired');
    await handleWebhook(db, body, signature);
  }
  return rows.length;
}

export async function intentByRef(db: Db, ref: string) {
  return one<any>(db, `select p.*, c.title, c.slug, e.user_id from payment_intents p join enrollments e on e.id=p.enrollment_id join challenges c on c.id=e.challenge_id where p.provider_ref=$1`, [ref]);
}
