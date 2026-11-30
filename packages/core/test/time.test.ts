import { describe, expect, it } from 'vitest';
import { resolveWallTime, formatInstant, addDaysWall } from '../src/time';

describe('resolveWallTime', () => {
  it('resolves a normal wall time', () => {
    const r = resolveWallTime('2026-12-06T20:00', 'Europe/London');
    expect(r.kind).toBe('exact');
    expect(r.instant.toISOString()).toBe('2026-12-06T20:00:00.000Z');
  });
  it('detects a nonexistent spring-forward time (US) and shifts forward', () => {
    const r = resolveWallTime('2027-03-14T02:30', 'America/New_York');
    expect(r.kind).toBe('nonexistent');
    // 02:30 EST would be 07:30Z; resolved wall is 03:30 EDT = 07:30Z
    expect(r.instant.toISOString()).toBe('2027-03-14T07:30:00.000Z');
    if (r.kind === 'nonexistent') expect(r.resolvedWall).toBe('2027-03-14T03:30');
  });
  it('detects an ambiguous fall-back time (EU) and picks the first occurrence', () => {
    const r = resolveWallTime('2026-10-25T02:30', 'Europe/Berlin');
    expect(r.kind).toBe('ambiguous');
    expect(r.instant.toISOString()).toBe('2026-10-25T00:30:00.000Z'); // CEST +2
    if (r.kind === 'ambiguous') expect(r.alternatives[0].toISOString()).toBe('2026-10-25T01:30:00.000Z');
  });
  it('handles southern hemisphere DST (Sydney, April fall-back)', () => {
    const r = resolveWallTime('2027-04-04T02:30', 'Australia/Sydney');
    expect(r.kind).toBe('ambiguous');
  });
  it('handles half-hour zones', () => {
    const r = resolveWallTime('2026-12-06T20:00', 'Asia/Kolkata');
    expect(r.instant.toISOString()).toBe('2026-12-06T14:30:00.000Z');
  });
  it('same deadline shown in London, Mexico City and Sydney', () => {
    const end = resolveWallTime('2026-12-06T20:00', 'Europe/London').instant;
    expect(formatInstant(end, 'Europe/London', 'en-GB', { withZone: true })).toMatch(/20:00/);
    expect(formatInstant(end, 'America/Mexico_City', 'es-MX', { withZone: true })).toMatch(/2:00/);
    expect(formatInstant(end, 'Australia/Sydney', 'en-AU', { withZone: true })).toMatch(/7:00.*am/i);
  });
  it('adds calendar days to a wall time', () => {
    expect(addDaysWall('2026-12-06T20:00', 7)).toBe('2026-12-13T20:00');
  });
  it('rejects unknown zones', () => {
    expect(() => resolveWallTime('2026-12-06T20:00', 'Mars/Olympus')).toThrow();
  });
});
