import { ALLOWED_PROPS, type EventName } from '@milecrew/core';
import { type Db, one } from '../db/pool';

/**
 * First-party analytics. Deduplicated by dedupe_key. Properties are allow-listed so routes, emails, tokens,
 * payment data and evidence can never enter analytics. Staff/demo/test users and test challenges are flagged internal.
 */
export async function track(db: Db, e: { name: EventName; userId?: string | null; anonId?: string | null; challengeId?: string | null; attributionCode?: string | null; marketCode?: string | null; props?: Record<string, unknown>; dedupeKey?: string | null; occurredAt?: Date }) {
  const props: Record<string, unknown> = {};
  for (const k of ALLOWED_PROPS) if (e.props && e.props[k] !== undefined) props[k] = e.props[k];
  let internal = false;
  if (e.userId) {
    const u = await one<{ i: boolean }>(db, 'select (is_staff or is_demo or is_test) as i from users where id=$1', [e.userId]);
    internal = !!u?.i;
  }
  if (!internal && e.challengeId) {
    const c = await one<{ is_test: boolean }>(db, 'select is_test from challenges where id=$1', [e.challengeId]);
    internal = !!c?.is_test;
  }
  // attribution: if not given, use the user's most recent unexpired touch
  let code = e.attributionCode ?? null;
  if (!code && e.userId) {
    const t = await one<{ code: string }>(db, 'select code from attribution_touches where user_id=$1 and expires_at > now() order by created_at desc limit 1', [e.userId]);
    code = t?.code ?? null;
  }
  const r = await db.query(
    `insert into product_events(name, user_id, anon_id, challenge_id, attribution_code, market_code, props, dedupe_key, is_internal, occurred_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,coalesce($10, now())) on conflict (dedupe_key) do nothing`,
    [e.name, e.userId ?? null, e.anonId ?? null, e.challengeId ?? null, code, e.marketCode ?? null, JSON.stringify(props), e.dedupeKey ?? null, internal, e.occurredAt ?? null],
  );
  return (r.rowCount ?? 0) > 0;
}
