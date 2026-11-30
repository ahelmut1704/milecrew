import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../env';
import { hmac, randomToken, safeEqual } from './util';

/**
 * Private evidence storage (local disk adapter). Files are never public; access is through short-lived signed URLs
 * checked server-side. Swap for Supabase Storage / S3 signed URLs in production with the same interface.
 */
export async function putEvidence(bytes: Buffer, contentType: string) {
  const key = `evidence/${randomToken(16)}`;
  const p = path.join(env.storageDir, key);
  await fs.mkdir(path.dirname(p), { recursive: true });
  await fs.writeFile(p, bytes);
  return { key, size: bytes.length, contentType };
}
export function signedUrl(key: string, ttlSec = 300) {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  return `/api/files/${encodeURIComponent(key)}?exp=${exp}&sig=${hmac(`${key}:${exp}`)}`;
}
export function verifySigned(key: string, exp: string, sig: string) {
  if (!exp || !sig || Number(exp) < Date.now() / 1000) return false;
  return safeEqual(sig, hmac(`${key}:${exp}`));
}
export async function readEvidence(key: string) {
  if (!/^evidence\/[A-Za-z0-9_-]+$/.test(key)) throw new Error('bad key');
  return fs.readFile(path.join(env.storageDir, key));
}
