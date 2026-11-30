import { describe, expect, it } from 'vitest';
import { computeCredit, type WindowRules } from '../src/eligibility';
import { detectAnomalies, initialReviewStatus, isLikelyDuplicate } from '../src/anomaly';
import { pointsToSegments, type Segment } from '../src/activity';

const H = 3600_000;
const start = Date.UTC(2026, 11, 7, 0, 0); // window start
const end = start + 7 * 24 * H;
const base: WindowRules = { windowStart: start, windowEnd: end, joinedAt: start - H, acceptedSources: ['gps_app', 'manual'], graceMinutes: 1440, financial: false };

function segs(from: number, minutes: number, mPerMin = 180): Segment[] {
  return Array.from({ length: minutes }, (_, i) => ({ t0: from + i * 60_000, t1: from + (i + 1) * 60_000, m: mPerMin }));
}

describe('computeCredit', () => {
  it('credits a run fully inside the window', () => {
    const r = computeCredit({ source: 'gps_app', startedAt: start + H, endedAt: start + H + 30 * 60_000, distanceM: 5400, movingS: 1800, segments: segs(start + H, 30), submittedAt: start + 2 * H }, base);
    expect(r.creditedM).toBe(5400);
  });
  it('end boundary is exclusive and credits only the in-window part of a GPS run', () => {
    const s = end - 10 * 60_000;
    const r = computeCredit({ source: 'gps_app', startedAt: s, endedAt: s + 20 * 60_000, distanceM: 3600, movingS: 1200, segments: segs(s, 20), submittedAt: end + H }, base);
    expect(r.creditedM).toBe(1800);
    expect(r.reasons).toContain('partial_boundary_segments');
  });
  it('credits the in-window part of a run crossing the start', () => {
    const s = start - 10 * 60_000;
    const r = computeCredit({ source: 'gps_app', startedAt: s, endedAt: s + 20 * 60_000, distanceM: 3600, movingS: 1200, segments: segs(s, 20), submittedAt: start + H }, base);
    expect(r.creditedM).toBe(1800);
  });
  it('only counts movement after joining (late entry)', () => {
    const joinedAt = start + 2 * H;
    const s = joinedAt - 10 * 60_000;
    const r = computeCredit({ source: 'gps_app', startedAt: s, endedAt: s + 20 * 60_000, distanceM: 3600, movingS: 1200, segments: segs(s, 20), submittedAt: joinedAt + H }, { ...base, joinedAt });
    expect(r.creditedM).toBe(1800);
  });
  it('rejects boundary-spanning runs without split data (documented policy)', () => {
    const r = computeCredit({ source: 'manual', startedAt: end - 10 * 60_000, endedAt: end + 10 * 60_000, distanceM: 3000, movingS: 1200, submittedAt: end + H }, base);
    expect(r).toMatchObject({ creditedM: 0, reasons: ['spans_boundary_no_splits'] });
  });
  it('grace extends submission, not running time', () => {
    const s = end - 40 * 60_000;
    const run = { source: 'gps_app' as const, startedAt: s, endedAt: s + 30 * 60_000, distanceM: 5400, movingS: 1800, segments: segs(s, 30) };
    expect(computeCredit({ ...run, submittedAt: end + 23 * H }, base).creditedM).toBe(5400);
    expect(computeCredit({ ...run, submittedAt: end + 24 * H }, base)).toMatchObject({ creditedM: 0, reasons: ['late_submission'] });
    const after = { ...run, startedAt: end + H, endedAt: end + 2 * H, segments: segs(end + H, 30), submittedAt: end + 3 * H };
    expect(computeCredit(after, base).creditedM).toBe(0);
  });
  it('never credits manual runs in a financial challenge by default', () => {
    const r = computeCredit({ source: 'manual', startedAt: start + H, endedAt: start + 2 * H, distanceM: 5000, movingS: 1800, submittedAt: start + 3 * H }, { ...base, financial: true });
    expect(r.reasons).toEqual(['unverified_source_financial']);
  });
  it('rejects sources the challenge does not accept', () => {
    const r = computeCredit({ source: 'simulated', startedAt: start + H, endedAt: start + 2 * H, distanceM: 5000, movingS: 1800, submittedAt: start + 3 * H }, base);
    expect(r.reasons).toEqual(['source_not_accepted']);
  });
  it('never credits more than reported distance', () => {
    const r = computeCredit({ source: 'gps_app', startedAt: start + H, endedAt: start + H + 10 * 60_000, distanceM: 1000, movingS: 600, segments: segs(start + H, 10), submittedAt: start + 2 * H }, base);
    expect(r.creditedM).toBe(1000);
  });
});

describe('anomalies', () => {
  it('does not flag one outlier reading', () => {
    const s = segs(start, 30);
    s[5] = { ...s[5], m: 700 }; // a single 11.7 m/s spike
    const a = { source: 'gps_app' as const, startedAt: start, endedAt: start + 30 * 60_000, distanceM: 5920, movingS: 1800, segments: s, submittedAt: start + H };
    expect(detectAnomalies(a, start + H)).toEqual([]);
    expect(initialReviewStatus(a, [])).toBe('accepted');
  });
  it('flags sustained vehicle speed with an explanation', () => {
    const s = segs(start, 10, 700);
    const a = { source: 'gps_app' as const, startedAt: start, endedAt: start + 10 * 60_000, distanceM: 7000, movingS: 600, segments: s, submittedAt: start + H };
    const f = detectAnomalies(a, start + H).map((x) => x.code);
    expect(f).toContain('sustained_vehicle_speed');
    expect(f).toContain('implausible_average_pace');
  });
  it('detects duplicates by overlap', () => {
    expect(isLikelyDuplicate({ startedAt: 0, endedAt: 100 }, { startedAt: 10, endedAt: 105 })).toBe(true);
    expect(isLikelyDuplicate({ startedAt: 0, endedAt: 100 }, { startedAt: 90, endedAt: 300 })).toBe(false);
  });
  it('converts GPS points to segments, dropping inaccurate fixes and long gaps', () => {
    const pts = [
      { t: 0, lat: 51.5, lng: -0.12, acc: 5 },
      { t: 10_000, lat: 51.5003, lng: -0.12, acc: 5 }, // ~33 m
      { t: 20_000, lat: 51.6, lng: -0.12, acc: 200 }, // dropped (bad accuracy)
      { t: 20_000, lat: 51.5006, lng: -0.12, acc: 8 },
      { t: 400_000, lat: 51.51, lng: -0.12, acc: 5 }, // gap > 2 min: not credited
    ];
    const r = pointsToSegments(pts);
    expect(r.segments).toHaveLength(2);
    expect(r.distanceM).toBeGreaterThan(60);
    expect(r.distanceM).toBeLessThan(70);
  });
});
