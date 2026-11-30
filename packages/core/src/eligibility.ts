import { type ActivityInput, type ActivitySource, isVerifiedSource } from './activity';

export type BoundaryPolicy = 'require_inside'; // documented in published rules

export type WindowRules = {
  windowStart: number; // challenge start (inclusive), ms
  windowEnd: number; // challenge end (exclusive), ms
  joinedAt: number; // enrollment time; only movement after this counts
  acceptedSources: ActivitySource[];
  graceMinutes: number; // submission grace after windowEnd (submission only, not running time)
  financial: boolean; // paid / sponsor reward
  allowUnverifiedForFinancial?: boolean; // default false
};

export type CreditResult = {
  creditedM: number;
  reasons: CreditReason[];
  method: 'segments' | 'whole' | 'none';
};

export type CreditReason =
  | 'ok'
  | 'source_not_accepted'
  | 'unverified_source_financial'
  | 'late_submission'
  | 'outside_window'
  | 'before_join'
  | 'partial_boundary_segments'
  | 'spans_boundary_no_splits';

/**
 * Deterministic credit computation for one activity against one enrollment.
 * - The eligible interval is [max(windowStart, joinedAt), windowEnd).
 * - With segments: credit the in-interval portion of each segment (linear within a segment; segments are
 *   seconds long, so this never estimates across a whole run).
 * - Without segments: the activity must lie entirely inside the interval, else 0 (policy 'require_inside').
 *   We never estimate eligible distance from elapsed time.
 * - Submission must arrive before windowEnd + grace.
 */
export function computeCredit(a: ActivityInput, w: WindowRules): CreditResult {
  const reasons: CreditReason[] = [];
  if (!w.acceptedSources.includes(a.source)) return { creditedM: 0, reasons: ['source_not_accepted'], method: 'none' };
  if (w.financial && !isVerifiedSource(a.source) && !w.allowUnverifiedForFinancial) return { creditedM: 0, reasons: ['unverified_source_financial'], method: 'none' };
  if (a.submittedAt >= w.windowEnd + w.graceMinutes * 60_000) return { creditedM: 0, reasons: ['late_submission'], method: 'none' };

  const lo = Math.max(w.windowStart, w.joinedAt);
  const hi = w.windowEnd;
  if (a.endedAt <= lo || a.startedAt >= hi) {
    return { creditedM: 0, reasons: [a.endedAt <= w.joinedAt && a.endedAt > w.windowStart ? 'before_join' : 'outside_window'], method: 'none' };
  }

  if (a.segments && a.segments.length > 0) {
    let total = 0;
    let partial = false;
    for (const s of a.segments) {
      if (s.t1 <= lo || s.t0 >= hi) {
        partial = true;
        continue;
      }
      const dur = s.t1 - s.t0;
      const in0 = Math.max(s.t0, lo);
      const in1 = Math.min(s.t1, hi);
      if (in0 > s.t0 || in1 < s.t1) partial = true;
      total += dur > 0 ? (s.m * (in1 - in0)) / dur : s.m;
    }
    // Never credit more than the source-reported distance
    const credited = Math.min(Math.floor(total), a.distanceM);
    if (partial) reasons.push('partial_boundary_segments');
    reasons.push('ok');
    return { creditedM: credited, reasons, method: 'segments' };
  }

  if (a.startedAt >= lo && a.endedAt <= hi) return { creditedM: a.distanceM, reasons: ['ok'], method: 'whole' };
  return { creditedM: 0, reasons: ['spans_boundary_no_splits'], method: 'none' };
}

export function isSubmissionOpen(now: number, windowEnd: number, graceMinutes: number): boolean {
  return now < windowEnd + graceMinutes * 60_000;
}
