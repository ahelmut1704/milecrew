import { describe, expect, it } from 'vitest';
import { settlePool, formatMoney, type SettlementEntry } from '../src/settlement';

const mk = (n: number, finished: number): SettlementEntry[] =>
  Array.from({ length: n }, (_, i) => ({ enrollmentId: `e${String(i).padStart(2, '0')}`, userId: `u${i}`, outcome: i < finished ? 'finished' : 'missed', completedAt: i < finished ? 1000 + i : null }));

describe('paid pool settlement', () => {
  it('worked fixture: 12 × $10.00, 6 finish, 15% fee on forfeitures → $18.50 per finisher', () => {
    const r = settlePool({ currency: 'USD', entryMinor: 1000, feeBps: 1500 }, mk(12, 6));
    expect(r.forfeitMinor).toBe(6000);
    expect(r.feeMinor).toBe(900);
    expect(r.bonusPoolMinor).toBe(5100);
    expect(r.perFinisherBonusMinor).toBe(850);
    expect(r.lines.filter((l) => l.outcome === 'finished').every((l) => l.totalMinor === 1850)).toBe(true);
    expect(r.lines.filter((l) => l.outcome === 'missed').every((l) => l.totalMinor === 0)).toBe(true);
    expect(r.paidOutMinor + r.feeMinor).toBe(r.collectedMinor);
    expect(formatMoney(1850, 'USD', 'en-US')).toBe('$18.50');
  });
  it('allocates remainder cents deterministically to earliest finishers', () => {
    const r = settlePool({ currency: 'USD', entryMinor: 1000, feeBps: 1500 }, mk(10, 3)); // forfeits 7000, fee 1050, pool 5950 → 1983 r1
    expect(r.perFinisherBonusMinor).toBe(1983);
    expect(r.remainderMinor).toBe(1);
    const fin = r.lines.filter((l) => l.outcome === 'finished');
    expect(fin.find((l) => l.enrollmentId === 'e00')!.bonusMinor).toBe(1984);
    expect(fin.filter((l) => l.bonusMinor === 1983)).toHaveLength(2);
    expect(r.paidOutMinor + r.feeMinor).toBe(r.collectedMinor);
    // order-independent
    const r2 = settlePool({ currency: 'USD', entryMinor: 1000, feeBps: 1500 }, mk(10, 3).reverse());
    expect(r2.lines).toEqual(r.lines);
  });
  it('nobody finishes → full refund, no fee', () => {
    const r = settlePool({ currency: 'EUR', entryMinor: 1000, feeBps: 1500 }, mk(5, 0));
    expect(r.scenario).toBe('none_finished');
    expect(r.feeMinor).toBe(0);
    expect(r.lines.every((l) => l.totalMinor === 1000)).toBe(true);
  });
  it('everyone finishes → entries returned, no fee', () => {
    const r = settlePool({ currency: 'EUR', entryMinor: 1000, feeBps: 1500 }, mk(5, 5));
    expect(r.scenario).toBe('all_finished');
    expect(r.paidOutMinor).toBe(5000);
  });
  it('cancelled → full refund', () => {
    expect(settlePool({ currency: 'USD', entryMinor: 1000, feeBps: 1500 }, mk(4, 2), { cancelled: true }).scenario).toBe('cancelled');
  });
  it('disqualified entries forfeit', () => {
    const e = mk(4, 2);
    e[3].outcome = 'disqualified';
    const r = settlePool({ currency: 'USD', entryMinor: 1000, feeBps: 0 }, e);
    expect(r.forfeitMinor).toBe(2000);
    expect(r.lines.find((l) => l.outcome === 'disqualified')!.totalMinor).toBe(0);
  });
  it('zero-decimal currencies reconcile', () => {
    const r = settlePool({ currency: 'JPY', entryMinor: 1000, feeBps: 1500 }, mk(7, 3));
    expect(r.paidOutMinor + r.feeMinor).toBe(r.collectedMinor);
  });
  it('fuzz: every pool reconciles exactly', () => {
    for (let n = 1; n <= 40; n++) for (let f = 0; f <= n; f++) for (const bps of [0, 333, 1500, 10000]) {
      const r = settlePool({ currency: 'USD', entryMinor: 777, feeBps: bps }, mk(n, f));
      expect(r.paidOutMinor + r.feeMinor).toBe(r.collectedMinor);
    }
  });
  it('rejects invalid input', () => {
    expect(() => settlePool({ currency: 'usd', entryMinor: 1000, feeBps: 0 }, [])).toThrow();
    expect(() => settlePool({ currency: 'USD', entryMinor: 10.5, feeBps: 0 }, [])).toThrow();
    const dup = mk(2, 1);
    dup[1].enrollmentId = dup[0].enrollmentId;
    expect(() => settlePool({ currency: 'USD', entryMinor: 1000, feeBps: 0 }, dup)).toThrow();
  });
});
