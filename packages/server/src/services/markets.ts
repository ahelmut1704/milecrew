import { type Capability, type MarketPolicy, evaluate, marketFor, type Decision } from '@milecrew/core';
import { type Db, many, one } from '../db/pool';
import { env } from '../env';
import { audit } from './util';

/** The single market policy service. Latest effective version per market wins; history is kept. */
export async function currentPolicy(db: Db, marketCode: string | null | undefined): Promise<MarketPolicy | null> {
  if (!marketCode) return null;
  const r = await one<{ market_code: string; version: number; capabilities: any }>(db,
    `select market_code, version, capabilities from market_policies where market_code=$1 and effective_at <= now() order by version desc limit 1`, [marketCode]);
  return r ? { marketCode: r.market_code, version: r.version, capabilities: r.capabilities } : null;
}

export async function userMarketSignals(db: Db, userId: string) {
  return one<{ residence_country: string | null; payout_country: string | null; locale: string; time_zone: string }>(db, 'select residence_country, payout_country, locale, time_zone from profiles where user_id=$1', [userId]);
}

/** Decide a capability for a user. Locale and time zone are never used. */
export async function decideForUser(db: Db, userId: string, cap: Capability, opts: { currency?: string } = {}): Promise<Decision & { market: string | null; policyVersion: number | null }> {
  const s = await userMarketSignals(db, userId);
  const market = marketFor(cap, { reportedResidence: s?.residence_country ?? null, payoutCountry: s?.payout_country ?? null });
  const policy = await currentPolicy(db, market);
  const d = evaluate(policy, cap, { currency: opts.currency, liveMoneyAllowed: env.liveMoneyEnabled });
  return { ...d, market, policyVersion: policy?.version ?? null };
}

export async function decideForMarket(db: Db, market: string | null, cap: Capability, opts: { currency?: string } = {}) {
  const policy = await currentPolicy(db, market);
  return evaluate(policy, cap, { currency: opts.currency, liveMoneyAllowed: env.liveMoneyEnabled });
}

/** New version of a market policy (append-only, audited). */
export async function publishPolicy(db: Db, actorId: string, marketCode: string, capabilities: MarketPolicy['capabilities'], reason: string) {
  const prev = await currentPolicy(db, marketCode);
  const version = (prev?.version ?? 0) + 1;
  await db.query('insert into market_policies(market_code, version, capabilities, created_by, reason) values ($1,$2,$3,$4,$5)', [marketCode, version, JSON.stringify(capabilities), actorId, reason]);
  await audit(db, { actorId, actorRole: 'admin', action: 'market_policy.publish', entityType: 'market_policy', entityId: `${marketCode}@${version}`, reason, before: prev?.capabilities ?? null, after: capabilities });
  return version;
}

export async function listPolicies(db: Db) {
  return many(db, `select distinct on (market_code) market_code, version, capabilities, effective_at, reason from market_policies order by market_code, version desc`);
}
