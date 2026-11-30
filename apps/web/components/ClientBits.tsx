'use client';
import { useState } from 'react';
import { brand } from '@milecrew/core';

export async function api<T = any>(path: string, body?: unknown, method = body ? 'POST' : 'GET'): Promise<T> {
  const r = await fetch(path, { method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.message ?? 'Request failed'), { code: j.error, details: j.details, status: r.status });
  return j as T;
}

/** Deep link into the installed app; harmless if the app isn't installed (the user stays on this page). */
export function OpenInApp({ path, label, ghost }: { path: string; label: string; ghost?: boolean }) {
  return <a className={`btn ${ghost ? 'ghost block' : ''} small`} href={`${brand.appScheme}://${path.replace(/^\//, '')}`} rel="nofollow">{label}</a>;
}

export function InviteButton({ slug }: { slug: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  async function make() {
    setErr(null);
    try { const r = await api<{ url: string }>('/api/invites', { slug }); setUrl(r.url); } catch (e) { setErr((e as Error).message); }
  }
  async function share() {
    if (!url) return;
    if (navigator.share) { try { await navigator.share({ title: 'Run with my crew this week', url }); return; } catch { /* cancelled */ } }
    await navigator.clipboard?.writeText(url); setCopied(true);
  }
  return (
    <div className="card flat stack" style={{ ['--s' as any]: '10px' }}>
      <h3>Invite your crew</h3>
      <p className="small muted" style={{ margin: 0 }}>A personal link to this week’s challenge. It shows the challenge, not your progress.</p>
      {!url ? <button className="btn ghost small" onClick={make}>Create invite link</button> : (
        <><input readOnly value={url} aria-label="Invite link" onFocus={(e) => e.currentTarget.select()} /><button className="btn small" onClick={share}>{copied ? 'Copied' : 'Share link'}</button></>
      )}
      {err && <p className="small" role="alert" style={{ color: 'var(--bad)' }}>{err}</p>}
    </div>
  );
}

export function SignOutButton() {
  return <button className="btn ghost small" onClick={async () => { await api('/api/auth/signout', {}); location.href = '/'; }}>Sign out</button>;
}
