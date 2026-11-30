import { tokenStore } from './storage';

export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: any) { super(message); }
}
/** JSON API client. Network failures throw ApiError(0, 'offline') so callers can queue and retry. */
export async function api<T = any>(path: string, body?: unknown, method?: string): Promise<T> {
  const token = await tokenStore.get();
  let r: Response;
  try {
    r = await fetch(`${API_URL}${path}`, {
      method: method ?? (body ? 'POST' : 'GET'),
      headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'omit',
    });
  } catch {
    throw new ApiError(0, 'offline', 'You’re offline.');
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, j.error ?? 'error', j.message ?? 'Something went wrong', j.details);
  return j as T;
}
