'use client';
import { useState } from 'react';
import { parseDistanceInput, type DistanceUnit } from '@milecrew/core';
import { api } from '@/components/ClientBits';

export function ManualLog({ units, locale, back }: { units: DistanceUnit; locale: string; back: string }) {
  const [dist, setDist] = useState('');
  const [minutes, setMinutes] = useState('');
  const [when, setWhen] = useState(() => new Date(Date.now() - 3600_000 - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [clientId] = useState(() => crypto.randomUUID()); // retry-safe: the same id is reused if the user taps twice
  const parsed = dist ? parseDistanceInput(dist, locale, units) : null;
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!parsed?.ok) return;
    const start = new Date(when);
    const mins = Math.max(1, Math.round(Number(minutes.replace(',', '.')) || 0));
    try {
      const r = await api<any>('/api/activities', { clientId, source: 'manual', startedAt: start.toISOString(), endedAt: new Date(start.getTime() + mins * 60_000).toISOString(), distanceM: parsed.meters, movingS: mins * 60, elapsedS: mins * 60, device: { platform: 'web' } });
      const counted = (r.credits ?? []).filter((c: any) => c.creditedM > 0).length;
      setMsg({ ok: true, text: r.activity.status === 'accepted' ? (counted ? `Logged. Counted toward ${counted} challenge${counted > 1 ? 's' : ''}.` : 'Logged, but it’s outside any challenge you’ve joined.') : r.activity.status === 'pending_review' ? 'Your run is under review. It will count if it meets the challenge rules.' : `Not counted: ${r.activity.statusReason}` });
    } catch (x) { setMsg({ ok: false, text: (x as Error).message }); }
  }
  return (
    <form className="card stack" onSubmit={submit}>
      <div><label htmlFor="d">Distance ({units})</label><input id="d" inputMode="decimal" value={dist} onChange={(e) => setDist(e.target.value)} placeholder={locale.startsWith('de') ? '5,2' : '5.2'} required />{parsed && !parsed.ok && <p role="alert" className="small" style={{ color: 'var(--bad)' }}>Enter a distance like {locale.startsWith('de') ? '5,2' : '5.2'}</p>}</div>
      <div><label htmlFor="m">Duration (minutes)</label><input id="m" inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} required /></div>
      <div><label htmlFor="w">Started at (your local time)</label><input id="w" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} required /></div>
      <button className="btn tape" disabled={!parsed?.ok}>Log run</button>
      {msg && <div className={`notice ${msg.ok ? 'ok' : 'bad'}`} role="status">{msg.text} <a href={back}>Back</a></div>}
    </form>
  );
}
