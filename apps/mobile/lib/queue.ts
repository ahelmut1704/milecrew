import { api, ApiError } from './api';
import { getJSON, setJSON } from './storage';

/**
 * Offline-first upload queue. A finished run is saved locally first, then submitted. Each item carries the
 * device-generated clientId, so retries (after a crash, timeout or reconnect) are idempotent on the server.
 */
export type QueuedRun = { clientId: string; payload: any; attempts: number; lastError?: string; queuedAt: number };
const KEY = 'mc_upload_queue_v1';
let flushing = false;
const listeners = new Set<(q: QueuedRun[]) => void>();

export const getQueue = () => getJSON<QueuedRun[]>(KEY, []);
async function save(q: QueuedRun[]) { await setJSON(KEY, q); listeners.forEach((l) => l(q)); }
export function onQueue(l: (q: QueuedRun[]) => void) { listeners.add(l); return () => { listeners.delete(l); }; }

export async function enqueueRun(payload: any) {
  const q = await getQueue();
  if (!q.some((x) => x.clientId === payload.clientId)) q.push({ clientId: payload.clientId, payload, attempts: 0, queuedAt: Date.now() });
  await save(q);
  return flush();
}

/** Try to submit everything. Permanent rejections (4xx other than auth/rate) are dropped with the reason kept. */
export async function flush(): Promise<{ sent: number; remaining: number; results: any[] }> {
  if (flushing) return { sent: 0, remaining: (await getQueue()).length, results: [] };
  flushing = true;
  const results: any[] = [];
  try {
    let q = await getQueue();
    let sent = 0;
    for (const item of [...q]) {
      try {
        const res = await api('/api/activities', { ...item.payload, recordedOffline: item.attempts > 0 || item.payload.recordedOffline });
        results.push(res);
        q = q.filter((x) => x.clientId !== item.clientId);
        sent++;
      } catch (e) {
        const err = e as ApiError;
        if (err.status >= 400 && err.status < 500 && ![401, 408, 429].includes(err.status)) {
          q = q.filter((x) => x.clientId !== item.clientId);
          results.push({ error: err.message, clientId: item.clientId });
        } else {
          item.attempts++;
          item.lastError = err.message;
          if (item.attempts === 3) api('/api/events', { name: 'offline_sync_failed', props: { reason: err.code } }).catch(() => {});
        }
      }
    }
    await save(q);
    return { sent, remaining: q.length, results };
  } finally {
    flushing = false;
  }
}
