/**
 * Paid-entry pool settlement (SANDBOX ruleset v1). Pure and deterministic; amounts in integer minor units.
 *
 * Published rules (see db seed rule text):
 *  1. Every runner pays the same fixed entry in one currency. Only captured payments enter the pool.
 *  2. A runner who clears the goal gets their entry back plus an equal share of the bonus pool.
 *  3. A runner who misses the goal, or is disqualified for breaking the rules, forfeits the entry.
 *  4. Service fee = floor(forfeitures × feeBps / 10 000). The fee is charged on forfeitures only, never on returned entries.
 *  5. Bonus pool = forfeitures − fee, split equally among finishers, rounded down to the minor unit.
 *     Remainder minor units go one each to finishers in order of who cleared the goal first (then enrollment id).
 *  6. Nobody finishes → every entry is refunded in full, no fee. Everyone finishes → every entry is returned, no fee.
 *  7. Challenge cancelled → full refund, no fee.
 *  8. Payment processing costs are absorbed by the platform in the sandbox and never deducted from payouts.
 */
export type Outcome = 'finished' | 'missed' | 'disqualified';
export type SettlementEntry = { enrollmentId: string; userId: string; outcome: Outcome; completedAt?: number | null };
export type PoolRules = { currency: string; entryMinor: number; feeBps: number };

export type SettlementLine = { enrollmentId: string; userId: string; outcome: Outcome; returnMinor: number; bonusMinor: number; totalMinor: number };
export type SettlementResult = {
  scenario: 'normal' | 'all_finished' | 'none_finished' | 'cancelled' | 'empty';
  currency: string;
  entryMinor: number;
  feeBps: number;
  entries: number;
  finishers: number;
  collectedMinor: number;
  forfeitMinor: number;
  feeMinor: number;
  bonusPoolMinor: number;
  perFinisherBonusMinor: number;
  remainderMinor: number;
  paidOutMinor: number;
  lines: SettlementLine[];
};

export class SettlementError extends Error {}

export function settlePool(rules: PoolRules, entries: SettlementEntry[], opts: { cancelled?: boolean } = {}): SettlementResult {
  if (!Number.isInteger(rules.entryMinor) || rules.entryMinor <= 0) throw new SettlementError('entryMinor must be a positive integer');
  if (!Number.isInteger(rules.feeBps) || rules.feeBps < 0 || rules.feeBps > 10_000) throw new SettlementError('feeBps out of range');
  if (!/^[A-Z]{3}$/.test(rules.currency)) throw new SettlementError('currency must be ISO 4217');
  const ids = new Set(entries.map((e) => e.enrollmentId));
  if (ids.size !== entries.length) throw new SettlementError('duplicate enrollment in settlement input');

  const n = entries.length;
  const collected = n * rules.entryMinor;
  const sorted = [...entries].sort((a, b) => (a.enrollmentId < b.enrollmentId ? -1 : a.enrollmentId > b.enrollmentId ? 1 : 0));
  const finishers = sorted.filter((e) => e.outcome === 'finished');
  const base = { currency: rules.currency, entryMinor: rules.entryMinor, feeBps: rules.feeBps, entries: n, finishers: finishers.length, collectedMinor: collected };

  const refundAll = (scenario: SettlementResult['scenario']): SettlementResult => ({
    ...base, scenario, forfeitMinor: 0, feeMinor: 0, bonusPoolMinor: 0, perFinisherBonusMinor: 0, remainderMinor: 0, paidOutMinor: collected,
    lines: sorted.map((e) => ({ enrollmentId: e.enrollmentId, userId: e.userId, outcome: e.outcome, returnMinor: rules.entryMinor, bonusMinor: 0, totalMinor: rules.entryMinor })),
  });

  if (n === 0) return { ...refundAll('empty'), lines: [] };
  if (opts.cancelled) return refundAll('cancelled');
  if (finishers.length === 0) return refundAll('none_finished');
  if (finishers.length === n) return refundAll('all_finished');

  const forfeit = (n - finishers.length) * rules.entryMinor;
  const fee = Math.floor((forfeit * rules.feeBps) / 10_000);
  const pool = forfeit - fee;
  const per = Math.floor(pool / finishers.length);
  const remainder = pool - per * finishers.length;
  const order = [...finishers].sort((a, b) => (a.completedAt ?? Infinity) - (b.completedAt ?? Infinity) || (a.enrollmentId < b.enrollmentId ? -1 : 1));
  const extra = new Map(order.slice(0, remainder).map((e) => [e.enrollmentId, 1]));

  const lines: SettlementLine[] = sorted.map((e) => {
    if (e.outcome !== 'finished') return { enrollmentId: e.enrollmentId, userId: e.userId, outcome: e.outcome, returnMinor: 0, bonusMinor: 0, totalMinor: 0 };
    const bonus = per + (extra.get(e.enrollmentId) ?? 0);
    return { enrollmentId: e.enrollmentId, userId: e.userId, outcome: e.outcome, returnMinor: rules.entryMinor, bonusMinor: bonus, totalMinor: rules.entryMinor + bonus };
  });
  const paidOut = lines.reduce((s, l) => s + l.totalMinor, 0);
  const result: SettlementResult = { ...base, scenario: 'normal', forfeitMinor: forfeit, feeMinor: fee, bonusPoolMinor: pool, perFinisherBonusMinor: per, remainderMinor: remainder, paidOutMinor: paidOut, lines };
  assertReconciles(result);
  return result;
}

export function assertReconciles(r: SettlementResult): void {
  const paid = r.lines.reduce((s, l) => s + l.totalMinor, 0);
  if (paid + r.feeMinor !== r.collectedMinor) throw new SettlementError(`pool does not reconcile: paid ${paid} + fee ${r.feeMinor} != collected ${r.collectedMinor}`);
}

/** Minor-unit exponent per ISO currency (subset; extend as markets are approved). */
export const CURRENCY_EXPONENT: Record<string, number> = { USD: 2, EUR: 2, GBP: 2, AUD: 2, CAD: 2, MXN: 2, JPY: 0, CHF: 2 };

export function formatMoney(minor: number, currency: string, locale: string, opts: { showCode?: boolean } = {}): string {
  const exp = CURRENCY_EXPONENT[currency] ?? 2;
  const s = new Intl.NumberFormat(locale, { style: 'currency', currency, currencyDisplay: opts.showCode ? 'code' : 'symbol', minimumFractionDigits: exp, maximumFractionDigits: exp }).format(minor / 10 ** exp);
  return s;
}
