/** Activity sources and their provenance labels. */
export const ACTIVITY_SOURCES = ['gps_app', 'manual', 'evidence', 'simulated', 'staff_seed'] as const;
export type ActivitySource = (typeof ACTIVITY_SOURCES)[number];

/** Sources that are verified by sensor data. Only these can qualify for live financial outcomes by default. */
export const VERIFIED_SOURCES: readonly ActivitySource[] = ['gps_app'];
export const isVerifiedSource = (s: string) => (VERIFIED_SOURCES as readonly string[]).includes(s);

/** Time-stamped segment: distance covered between t0 and t1 (UTC ms). Derived on-device from GPS fixes. */
export type Segment = { t0: number; t1: number; m: number };

export type ActivityInput = {
  source: ActivitySource;
  startedAt: number; // ms
  endedAt: number;
  distanceM: number; // source-reported
  movingS: number;
  segments?: Segment[] | null;
  submittedAt: number;
};

/** A GPS point as captured on device. Raw traces are stored restricted; only segments are used for credit. */
export type TracePoint = { t: number; lat: number; lng: number; acc?: number | null };

const R = 6371008.8;
export function haversine(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * Convert GPS points to segments. Drops fixes with poor accuracy (> 50 m) and treats
 * stationary jitter (< 2 m between fixes) as non-moving. Pauses (gaps flagged by the recorder) split runs.
 */
export function pointsToSegments(points: TracePoint[], opts: { maxAccuracyM?: number } = {}): { segments: Segment[]; distanceM: number; movingS: number } {
  const maxAcc = opts.maxAccuracyM ?? 50;
  const good = points.filter((p) => p.acc == null || p.acc <= maxAcc).sort((a, b) => a.t - b.t);
  const segments: Segment[] = [];
  let movingMs = 0;
  for (let i = 1; i < good.length; i++) {
    const a = good[i - 1];
    const b = good[i];
    const dt = b.t - a.t;
    if (dt <= 0 || dt > 120_000) continue; // gap > 2 min is a pause/signal loss: no distance credited across it
    const d = haversine(a, b);
    if (d < 2) continue;
    segments.push({ t0: a.t, t1: b.t, m: d });
    movingMs += dt;
  }
  const distanceM = Math.round(segments.reduce((s, x) => s + x.m, 0));
  return { segments, distanceM, movingS: Math.round(movingMs / 1000) };
}
