import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { haversine, type TracePoint } from '@milecrew/core';
import { getJSON, setJSON, remove } from './storage';

/**
 * Run recorder. The active session is persisted to local storage on every GPS fix, so a run survives an app
 * restart or OS kill and can be recovered. With the screen locked, fixes arrive via a background location task
 * (iOS background mode / Android foreground service). Pause stops distance accrual; segments across a pause
 * are not credited (the server enforces this too: gaps > 2 min are never credited).
 */
export const TASK = 'milecrew-run-location';
const KEY = 'mc_active_run_v1';

export type RunState = {
  clientId: string; startedAt: number; status: 'recording' | 'paused';
  points: TracePoint[]; pausedMs: number; pauseStartedAt: number | null; lastFixAt: number | null; lastAccuracy: number | null; simulated?: boolean;
};

export async function loadRun(): Promise<RunState | null> { return getJSON<RunState | null>(KEY, null); }
async function saveRun(r: RunState) { await setJSON(KEY, r); }

export async function addFixes(locs: { coords: { latitude: number; longitude: number; accuracy: number | null }; timestamp: number }[]) {
  const r = await loadRun();
  if (!r || r.status !== 'recording') return;
  for (const l of locs) {
    if (r.points.length && l.timestamp <= r.points[r.points.length - 1].t) continue;
    r.points.push({ t: l.timestamp, lat: l.coords.latitude, lng: l.coords.longitude, acc: l.coords.accuracy });
    r.lastFixAt = l.timestamp;
    r.lastAccuracy = l.coords.accuracy;
  }
  await saveRun(r);
}

if (Platform.OS !== 'web') {
  TaskManager.defineTask(TASK, async ({ data, error }: any) => {
    if (error || !data?.locations) return;
    await addFixes(data.locations);
  });
}

export function stats(r: RunState, now = Date.now()) {
  let m = 0;
  const pts = r.points.filter((p) => p.acc == null || p.acc <= 50);
  for (let i = 1; i < pts.length; i++) {
    const dt = pts[i].t - pts[i - 1].t;
    if (dt <= 0 || dt > 120_000) continue;
    const d = haversine(pts[i - 1], pts[i]);
    if (d >= 2) m += d;
  }
  const pausedNow = r.status === 'paused' && r.pauseStartedAt ? now - r.pauseStartedAt : 0;
  const elapsedMs = now - r.startedAt;
  return { distanceM: Math.round(m), elapsedS: Math.floor(elapsedMs / 1000), movingS: Math.max(0, Math.floor((elapsedMs - r.pausedMs - pausedNow) / 1000)) };
}

export type Permission = 'granted' | 'denied' | 'undetermined';
export async function permissionStatus(): Promise<Permission> {
  const p = await Location.getForegroundPermissionsAsync();
  return p.granted ? 'granted' : p.canAskAgain ? 'undetermined' : 'denied';
}
export async function requestPermission(): Promise<Permission> {
  const p = await Location.requestForegroundPermissionsAsync();
  return p.granted ? 'granted' : p.canAskAgain ? 'undetermined' : 'denied';
}

let watcher: Location.LocationSubscription | null = null;
let simTimer: ReturnType<typeof setInterval> | null = null;

async function startUpdates(r: RunState) {
  if (r.simulated) {
    // DEV-ONLY simulator (labelled source 'simulated'; never counts for rewards): a steady 6:00/km loop.
    let i = r.points.length;
    simTimer = setInterval(() => {
      const a = (i * 2.78 * 2) / 400; i++;
      addFixes([{ coords: { latitude: 51.53 + (400 * Math.sin(a)) / 111320, longitude: -0.12 + (400 * (1 - Math.cos(a))) / 69000, accuracy: 5 }, timestamp: Date.now() }]);
    }, 2000);
    return;
  }
  if (Platform.OS !== 'web') {
    await Location.startLocationUpdatesAsync(TASK, {
      accuracy: Location.Accuracy.BestForNavigation, distanceInterval: 5, timeInterval: 5000,
      activityType: Location.LocationActivityType.Fitness, pausesUpdatesAutomatically: false, showsBackgroundLocationIndicator: true,
      foregroundService: { notificationTitle: 'Recording your run', notificationBody: 'Tap to return. Stops when you finish.', killServiceOnDestroy: false },
    });
  } else {
    watcher = await Location.watchPositionAsync({ accuracy: Location.Accuracy.Highest, timeInterval: 5000, distanceInterval: 5 }, (l) => addFixes([l as any]));
  }
}
async function stopUpdates() {
  if (simTimer) { clearInterval(simTimer); simTimer = null; }
  watcher?.remove(); watcher = null;
  if (Platform.OS !== 'web' && (await Location.hasStartedLocationUpdatesAsync(TASK).catch(() => false))) await Location.stopLocationUpdatesAsync(TASK);
}

export async function start(opts: { simulated?: boolean } = {}) {
  const r: RunState = { clientId: cryptoRandomUUID(), startedAt: Date.now(), status: 'recording', points: [], pausedMs: 0, pauseStartedAt: null, lastFixAt: null, lastAccuracy: null, simulated: opts.simulated };
  await saveRun(r);
  await startUpdates(r);
  return r;
}
/** Resume after an app restart: keep the persisted session and re-attach location updates. */
export async function recover(): Promise<RunState | null> {
  const r = await loadRun();
  if (r && r.status === 'recording') await startUpdates(r).catch(() => {});
  return r;
}
export async function pause() {
  const r = await loadRun(); if (!r) return null;
  r.status = 'paused'; r.pauseStartedAt = Date.now();
  await saveRun(r); await stopUpdates();
  return r;
}
export async function resume() {
  const r = await loadRun(); if (!r) return null;
  if (r.pauseStartedAt) r.pausedMs += Date.now() - r.pauseStartedAt;
  r.status = 'recording'; r.pauseStartedAt = null;
  await saveRun(r); await startUpdates(r);
  return r;
}
/** Finish: build the upload payload (idempotent clientId), clear the active session. */
export async function finish() {
  const r = await loadRun(); if (!r) return null;
  await stopUpdates();
  if (r.pauseStartedAt) r.pausedMs += Date.now() - r.pauseStartedAt;
  const s = stats({ ...r, status: 'recording' });
  const endedAt = Math.max(Date.now(), (r.points.at(-1)?.t ?? r.startedAt) + 1000);
  const payload = {
    clientId: r.clientId, source: r.simulated ? 'simulated' : 'gps_app', startedAt: new Date(r.startedAt).toISOString(), endedAt: new Date(endedAt).toISOString(),
    distanceM: s.distanceM, movingS: s.movingS, elapsedS: Math.floor((endedAt - r.startedAt) / 1000), points: r.points, recordedOffline: false, device: { platform: Platform.OS, appVersion: '0.1.0' },
  };
  await remove(KEY);
  return payload;
}
export async function discard() { await stopUpdates(); await remove(KEY); }

function cryptoRandomUUID(): string {
  const g: any = globalThis as any;
  if (g.crypto?.randomUUID) return g.crypto.randomUUID();
  // RFC4122 v4 from Math.random as last resort (expo-crypto used where available)
  try { return require('expo-crypto').randomUUID(); } catch { /* fall through */ }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16); });
}
