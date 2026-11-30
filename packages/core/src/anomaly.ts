import type { ActivityInput, Segment } from './activity';

/**
 * Explainable anomaly signals. Each flag carries a code and a plain reason. One unusual reading never
 * flags a run on its own: speed checks require sustained evidence.
 */
export type AnomalyFlag = { code: AnomalyCode; detail: string };
export type AnomalyCode = 'implausible_average_pace' | 'sustained_vehicle_speed' | 'teleport_jump' | 'unverified_large_claim' | 'moving_time_exceeds_elapsed' | 'future_timestamp';

export const ANOMALY_LIMITS = {
  maxAvgSpeedMps: 6.5, // ~2:34 /km average over a whole run
  vehicleSpeedMps: 9.0, // ~1:51 /km
  vehicleSustainS: 60, // seconds of segments above vehicleSpeed before flagging
  teleportM: 1000, // single segment jump
  manualLargeM: 42_195,
} as const;

export function detectAnomalies(a: ActivityInput, now: number): AnomalyFlag[] {
  const flags: AnomalyFlag[] = [];
  const elapsedS = Math.max(1, (a.endedAt - a.startedAt) / 1000);
  if (a.endedAt > now + 5 * 60_000) flags.push({ code: 'future_timestamp', detail: 'Run ends in the future.' });
  if (a.movingS > elapsedS + 5) flags.push({ code: 'moving_time_exceeds_elapsed', detail: 'Moving time is longer than elapsed time.' });
  const avg = a.distanceM / Math.max(1, a.movingS || elapsedS);
  if (a.distanceM > 1000 && avg > ANOMALY_LIMITS.maxAvgSpeedMps) flags.push({ code: 'implausible_average_pace', detail: `Average speed ${(avg * 3.6).toFixed(1)} km/h is faster than our running limit.` });
  if (a.segments?.length) {
    const fastS = sustainedFast(a.segments);
    if (fastS >= ANOMALY_LIMITS.vehicleSustainS) flags.push({ code: 'sustained_vehicle_speed', detail: `${Math.round(fastS)} s at vehicle-like speed.` });
    const jump = a.segments.find((s) => s.m > ANOMALY_LIMITS.teleportM);
    if (jump) flags.push({ code: 'teleport_jump', detail: `A single GPS jump of ${Math.round(jump.m)} m.` });
  }
  if ((a.source === 'manual' || a.source === 'evidence') && a.distanceM > ANOMALY_LIMITS.manualLargeM) flags.push({ code: 'unverified_large_claim', detail: 'Self-reported run longer than a marathon.' });
  return flags;
}

/** Longest consecutive streak of fast segments, in seconds; requires >= 3 readings so a single bad fix never counts. */
function sustainedFast(segs: Segment[]): number {
  let best = 0, cur = 0, n = 0;
  for (const s of segs) {
    const dt = (s.t1 - s.t0) / 1000;
    if (dt > 0 && s.m / dt > ANOMALY_LIMITS.vehicleSpeedMps) { cur += dt; n++; }
    else { cur = 0; n = 0; }
    if (n >= 3) best = Math.max(best, cur);
  }
  return best;
}

/** Initial review routing. Flagged runs and evidence uploads go to staff review; others auto-accept. */
export function initialReviewStatus(a: ActivityInput, flags: AnomalyFlag[]): 'accepted' | 'pending_review' {
  if (flags.length > 0) return 'pending_review';
  if (a.source === 'evidence') return 'pending_review';
  return 'accepted';
}

/** Two activities from the same runner overlapping by more than half of the shorter one are duplicates. */
export function overlapRatio(a: { startedAt: number; endedAt: number }, b: { startedAt: number; endedAt: number }): number {
  const ov = Math.min(a.endedAt, b.endedAt) - Math.max(a.startedAt, b.startedAt);
  const shorter = Math.min(a.endedAt - a.startedAt, b.endedAt - b.startedAt);
  if (ov <= 0 || shorter <= 0) return 0;
  return ov / shorter;
}
export const isLikelyDuplicate = (a: { startedAt: number; endedAt: number }, b: { startedAt: number; endedAt: number }) => overlapRatio(a, b) > 0.5;
