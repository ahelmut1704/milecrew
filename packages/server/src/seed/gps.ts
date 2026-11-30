import type { TracePoint } from '@milecrew/core';

/**
 * Synthetic GPS trace generator for seed data, tests and the simulator. Produces a loop around a center point
 * at a steady pace with light jitter. Clearly synthetic: used only for demo/test data.
 */
export function synthTrace(opts: { startMs: number; distanceM: number; paceSecPerKm: number; lat: number; lng: number; intervalS?: number; speedOverrideMps?: number }): TracePoint[] {
  const interval = opts.intervalS ?? 5;
  const speed = opts.speedOverrideMps ?? 1000 / opts.paceSecPerKm;
  const n = Math.ceil(opts.distanceM / (speed * interval));
  const radiusM = 400;
  const pts: TracePoint[] = [];
  let travelled = 0;
  for (let i = 0; i <= n; i++) {
    const angle = travelled / radiusM;
    const dLat = (radiusM * Math.sin(angle)) / 111_320;
    const dLng = (radiusM * (1 - Math.cos(angle))) / (111_320 * Math.cos((opts.lat * Math.PI) / 180));
    pts.push({ t: opts.startMs + i * interval * 1000, lat: opts.lat + dLat, lng: opts.lng + dLng, acc: 6 });
    travelled += speed * interval;
  }
  return pts;
}

export const CITIES = {
  london: { lat: 51.5308, lng: -0.1238 },
  mexico: { lat: 19.4204, lng: -99.1819 },
  sydney: { lat: -33.8915, lng: 151.2767 },
  berlin: { lat: 52.5147, lng: 13.3501 },
  nyc: { lat: 40.7812, lng: -73.9665 },
};
