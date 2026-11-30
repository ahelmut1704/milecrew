'use client';
import { useState } from 'react';
import { api } from './ClientBits';

/** Email one-time-code sign-in. Collects only the email. Device language/zone/units become editable defaults. */
export function EmailSignIn({ onDone, devHint }: { onDone: () => void; devHint?: boolean }) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [devCode, setDevCode] = useState<string | null>(null);

  async function send(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      await api('/api/auth/request-code', { email, locale: navigator.language });
      setStep('code');
      if (devHint) { const r = await api<{ code: string | null }>(`/api/dev/latest-code?email=${encodeURIComponent(email)}`).catch(() => null); setDevCode(r?.code ?? null); }
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  async function verify(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      await api('/api/auth/verify', { email, code: code.trim(), locale: navigator.language, timeZone: tz, deviceLabel: 'web' });
      onDone();
    } catch { setErr('That code didn’t work. Check it and try again.'); } finally { setBusy(false); }
  }
  return step === 'email' ? (
    <form onSubmit={send} className="stack" style={{ ['--s' as any]: '12px' }}>
      <div><label htmlFor="email">Email</label><input id="email" type="email" autoComplete="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
      <p className="small muted" style={{ margin: 0 }}>We’ll send a 6-digit code. No password. Same email works on any device.</p>
      <button className="btn tape block" disabled={busy}>{busy ? 'Sending…' : 'Send code'}</button>
      {err && <p role="alert" className="small" style={{ color: 'var(--bad)' }}>{err}</p>}
    </form>
  ) : (
    <form onSubmit={verify} className="stack" style={{ ['--s' as any]: '12px' }}>
      <p className="small" style={{ margin: 0 }}>Code sent to <b>{email}</b>. <button type="button" className="linkish" onClick={() => setStep('email')}>Change</button></p>
      <div><label htmlFor="code">6-digit code</label><input id="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></div>
      {devCode && <p className="tiny notice tape" data-testid="dev-code">Local dev outbox: your code is <b>{devCode}</b></p>}
      <button className="btn tape block" disabled={busy}>{busy ? 'Checking…' : 'Verify'}</button>
      {err && <p role="alert" className="small" style={{ color: 'var(--bad)' }}>{err}</p>}
    </form>
  );
}
