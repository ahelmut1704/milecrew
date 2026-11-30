import { describe, expect, it } from 'vitest';
import { en } from '../src/i18n/en';
import { de } from '../src/i18n/de';
import { createT, formatRemaining } from '../src/i18n';
import { assertTransition, challengeTransitions, enrollmentTransitions, challengeView } from '../src/states';
import { evaluate, type MarketPolicy } from '../src/market';

describe('i18n', () => {
  it('German covers every English key with the same placeholders', () => {
    for (const k of Object.keys(en) as (keyof typeof en)[]) {
      expect(de[k], k).toBeTruthy();
      const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
      expect(ph(de[k]), k).toBe(ph(en[k]));
    }
  });
  it('pluralizes and formats numbers per locale', () => {
    expect(createT('en-US').tp('challenge.runners', 1)).toBe('1 runner');
    expect(createT('en-US').tp('challenge.runners', 1200)).toBe('1,200 runners');
    expect(createT('de-DE').tp('challenge.runners', 1200)).toBe('1.200 Läufer:innen');
    expect(formatRemaining(2 * 86_400_000 + 3 * 3_600_000, 'de')).toBe('2 Tage 3 Std.');
  });
});

describe('state machines', () => {
  it('allows the happy path and rejects skips', () => {
    expect(() => assertTransition('challenge', challengeTransitions, 'draft', 'published')).not.toThrow();
    expect(() => assertTransition('challenge', challengeTransitions, 'draft', 'finalized')).toThrow();
    expect(() => assertTransition('challenge', challengeTransitions, 'finalized', 'cancelled')).toThrow();
    expect(() => assertTransition('enrollment', enrollmentTransitions, 'cancelled', 'active')).toThrow();
  });
  it('derives runner-facing views', () => {
    const base = { status: 'active' as const, now: 100, startAt: 50, endAt: 200, enrollUntil: 180, graceMinutes: 0 };
    expect(challengeView({ ...base })).toBe('open');
    expect(challengeView({ ...base, now: 190 })).toBe('closed_to_entry');
    expect(challengeView({ ...base, enrollment: { status: 'active', goalM: 5000, approvedM: 5000, pendingM: 0 } })).toBe('goal_cleared');
    expect(challengeView({ ...base, now: 210, enrollment: { status: 'active', goalM: 5000, approvedM: 100, pendingM: 0 } })).toBe('awaiting_review');
    expect(challengeView({ ...base, status: 'cancelled' })).toBe('cancelled');
  });
});

describe('market policy', () => {
  const gb: MarketPolicy = { marketCode: 'GB', version: 1, capabilities: { free_participation: { enabled: true }, paid_entry: { enabled: true, environment: 'sandbox', currencies: ['GBP', 'USD'] } } };
  it('defaults financial capabilities to disabled', () => {
    expect(evaluate(gb, 'sponsor_perk')).toEqual({ allowed: false, reason: 'capability_disabled' });
    expect(evaluate(null, 'paid_entry')).toEqual({ allowed: false, reason: 'market_unknown' });
    expect(evaluate(null, 'free_participation').allowed).toBe(true);
  });
  it('enforces sandbox / live approval and currency', () => {
    expect(evaluate(gb, 'paid_entry', { currency: 'GBP' })).toEqual({ allowed: true, environment: 'sandbox' });
    expect(evaluate(gb, 'paid_entry', { currency: 'EUR' })).toMatchObject({ allowed: false, reason: 'currency_not_supported' });
    const live: MarketPolicy = { ...gb, capabilities: { paid_entry: { enabled: true, environment: 'live' } } };
    expect(evaluate(live, 'paid_entry')).toMatchObject({ allowed: false, reason: 'live_requires_approval' });
  });
});
