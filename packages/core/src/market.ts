/**
 * Market policy: one evaluator used by discovery, enrollment, checkout, rewards and settlement.
 * Policies are versioned rows in the database (market_policies). Financial capabilities default to DISABLED
 * when there is no approved configuration.
 */
export const CAPABILITIES = ['free_participation', 'sponsor_perk', 'charity_campaign', 'paid_entry', 'withdrawal', 'membership'] as const;
export type Capability = (typeof CAPABILITIES)[number];
export const FINANCIAL_CAPABILITIES: Capability[] = ['sponsor_perk', 'charity_campaign', 'paid_entry', 'withdrawal', 'membership'];

export type CapabilityConfig = {
  enabled: boolean;
  /** 'sandbox' = test money only; 'live' requires documented approval reference */
  environment?: 'sandbox' | 'live';
  approvalRef?: string | null;
  currencies?: string[];
  note?: string;
};
export type MarketPolicy = { marketCode: string; version: number; capabilities: Partial<Record<Capability, CapabilityConfig>> };

export type Decision = { allowed: true; environment: 'sandbox' | 'live' | 'n/a' } | { allowed: false; reason: 'market_unknown' | 'capability_disabled' | 'live_requires_approval' | 'currency_not_supported' | 'runtime_live_disabled' };

/** Which code identifies the market for a given decision — kept independent from locale/timezone. */
export type MarketSignals = {
  appLocale?: string; // never used for eligibility
  timeZone?: string; // never used for eligibility
  reportedResidence?: string | null; // ISO 3166-1 alpha-2 the runner states
  payoutCountry?: string | null; // for withdrawal
  verifiedCountry?: string | null; // when a mode requires verification
};

export function marketFor(cap: Capability, s: MarketSignals): string | null {
  if (cap === 'withdrawal') return s.payoutCountry ?? null;
  if (cap === 'free_participation') return s.reportedResidence ?? 'ZZ'; // free works everywhere supported; ZZ = unknown/global
  return s.verifiedCountry ?? s.reportedResidence ?? null;
}

export function evaluate(policy: MarketPolicy | null | undefined, cap: Capability, opts: { currency?: string; liveMoneyAllowed?: boolean } = {}): Decision {
  if (!policy) return cap === 'free_participation' ? { allowed: true, environment: 'n/a' } : { allowed: false, reason: 'market_unknown' };
  const c = policy.capabilities[cap];
  if (!c || !c.enabled) return cap === 'free_participation' && !c ? { allowed: true, environment: 'n/a' } : { allowed: false, reason: 'capability_disabled' };
  if (FINANCIAL_CAPABILITIES.includes(cap)) {
    const env = c.environment ?? 'sandbox';
    if (env === 'live') {
      if (!c.approvalRef) return { allowed: false, reason: 'live_requires_approval' };
      if (!opts.liveMoneyAllowed) return { allowed: false, reason: 'runtime_live_disabled' };
    }
    if (opts.currency && c.currencies && !c.currencies.includes(opts.currency)) return { allowed: false, reason: 'currency_not_supported' };
    return { allowed: true, environment: env };
  }
  return { allowed: true, environment: 'n/a' };
}

/**
 * Policy on market closure / travel (documented in docs/market-policy.md):
 * - Eligibility is checked at enrollment and at each financial checkpoint (checkout, settlement payout).
 * - An enrollment that was lawful when made keeps its obligations: entries are either settled per the accepted
 *   rule version or refunded in full; a closure never silently erases an entitlement.
 * - Travel does not change reportedResidence; the market is not derived from GPS or time zone.
 */
export const MARKET_CHANGE_POLICY = 'grandfather_or_refund' as const;
