import { describe, expect, it } from 'vitest';
import { parseDistanceInput, formatDistance, fromUnit, formatGoal } from '../src/units';

describe('distance parsing per locale', () => {
  it('en-US decimal point', () => expect(parseDistanceInput('5.5', 'en-US', 'km')).toEqual({ ok: true, meters: 5500, value: 5.5 }));
  it('de-DE decimal comma', () => expect(parseDistanceInput('5,5', 'de-DE', 'km')).toEqual({ ok: true, meters: 5500, value: 5.5 }));
  it('de-DE accepts a phone-keyboard dot', () => expect(parseDistanceInput('5.5', 'de-DE', 'km')).toMatchObject({ ok: true, meters: 5500 }));
  it('de-DE rejects a thousands dot ambiguity like 1.234 as km grouping (too large)', () => expect(parseDistanceInput('1.234', 'de-DE', 'km')).toMatchObject({ ok: false }));
  it('fr-FR comma', () => expect(parseDistanceInput('3,1', 'fr-FR', 'mi')).toMatchObject({ ok: true, meters: 4989 }));
  it('rejects junk', () => {
    expect(parseDistanceInput('abc', 'en-US', 'km')).toMatchObject({ ok: false, error: 'invalid' });
    expect(parseDistanceInput('1.2.3', 'en-US', 'km')).toMatchObject({ ok: false });
    expect(parseDistanceInput('', 'en-US', 'km')).toMatchObject({ ok: false, error: 'empty' });
    expect(parseDistanceInput('-3', 'en-US', 'km')).toMatchObject({ ok: false, error: 'negative' });
  });
  it('miles convert to integer meters', () => expect(fromUnit(3.1, 'mi')).toBe(4989));
  it('display floors so a goal is never shown as cleared early', () => {
    expect(formatDistance(4999, 'km', 'en-US')).toBe('4.9 km');
    expect(formatDistance(5000, 'km', 'de-DE')).toBe('5,0 km');
    expect(formatDistance(16093, 'mi', 'en-US')).toBe('9.9 mi');
  });
  it('goal labels', () => {
    expect(formatGoal(10000, 'km', 'en')).toBe('10 km');
    expect(formatGoal(10000, 'mi', 'en')).toBe('6.2 mi');
  });
});
