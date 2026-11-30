'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/components/ClientBits';

export function ProfileForm({ profile }: { profile: any }) {
  const router = useRouter();
  const [p, setP] = useState(profile);
  const [saved, setSaved] = useState(false);
  const zones = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [p.timeZone];
  async function save(e: React.FormEvent) {
    e.preventDefault(); setSaved(false);
    await api('/api/me', { displayName: p.displayName, locale: p.locale, units: p.units, timeZone: p.timeZone, residenceCountry: p.residenceCountry || null, notifications: { reminders: p.reminders, marketing: p.marketing, quietStartHour: Number(p.quietStartHour), quietEndHour: Number(p.quietEndHour) } }, 'PATCH');
    setSaved(true); router.refresh();
  }
  return (
    <form className="card flat stack" onSubmit={save} style={{ ['--s' as any]: '12px' }}>
      <h2 style={{ fontSize: 22 }}>Profile & preferences</h2>
      <p className="tiny muted" style={{ margin: 0 }}>Signed in as {p.email}. Language, units, time zone and country are separate settings. Changing your time zone changes how deadlines are displayed, never the deadline itself.</p>
      <div><label htmlFor="dn">Display name (what your crew sees)</label><input id="dn" value={p.displayName} maxLength={40} onChange={(e) => setP({ ...p, displayName: e.target.value })} /></div>
      <div className="grid grid-2">
        <div><label htmlFor="lang">Language</label><select id="lang" value={p.locale} onChange={(e) => setP({ ...p, locale: e.target.value })}>{[['en-GB', 'English (UK)'], ['en-US', 'English (US)'], ['en-AU', 'English (AU)'], ['de-DE', 'Deutsch'], ['es-MX', 'Español (MX) — app in English']].map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        <div><label htmlFor="units">Units</label><select id="units" value={p.units} onChange={(e) => setP({ ...p, units: e.target.value })}><option value="km">Kilometres</option><option value="mi">Miles</option></select></div>
      </div>
      <div className="grid grid-2">
        <div><label htmlFor="tz">Time zone</label><select id="tz" value={p.timeZone} onChange={(e) => setP({ ...p, timeZone: e.target.value })}>{zones.map((z: string) => <option key={z}>{z}</option>)}</select></div>
        <div><label htmlFor="res">Country you live in</label><input id="res" maxLength={2} placeholder="e.g. GB" value={p.residenceCountry ?? ''} onChange={(e) => setP({ ...p, residenceCountry: e.target.value.toUpperCase() })} /></div>
      </div>
      <label className="check"><input type="checkbox" checked={p.reminders} onChange={(e) => setP({ ...p, reminders: e.target.checked })} /><span>Helpful reminders (at most one per challenge)</span></label>
      <label className="check"><input type="checkbox" checked={p.marketing} onChange={(e) => setP({ ...p, marketing: e.target.checked })} /><span>News and new challenges by email</span></label>
      <div className="grid grid-2">
        <div><label htmlFor="qs">Quiet hours from</label><input id="qs" type="number" min={0} max={23} value={p.quietStartHour} onChange={(e) => setP({ ...p, quietStartHour: e.target.value })} /></div>
        <div><label htmlFor="qe">until</label><input id="qe" type="number" min={0} max={23} value={p.quietEndHour} onChange={(e) => setP({ ...p, quietEndHour: e.target.value })} /></div>
      </div>
      <button className="btn">Save</button>{saved && <span role="status" className="small">Saved.</span>}
    </form>
  );
}

export function DangerZone() {
  const [confirm, setConfirm] = useState('');
  return (
    <div className="card flat stack" style={{ ['--s' as any]: '12px' }}>
      <h2 style={{ fontSize: 22 }}>Your data</h2>
      <a className="btn ghost" href="/api/me/export">Download my data (JSON)</a>
      <p className="small muted" style={{ margin: 0 }}>Deleting removes your profile, runs and routes. Records we must keep for settlements are kept without your name or email.</p>
      <label htmlFor="del">Type DELETE to confirm</label>
      <input id="del" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
      <button className="btn ghost" disabled={confirm !== 'DELETE'} onClick={async () => { await api('/api/me/delete', { confirm }); location.href = '/'; }}>Delete my account</button>
      <a href="/help" className="small">Help & support</a>
    </div>
  );
}

export function AppealButton({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState('');
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (sent) return <span className="small">Appeal sent. A person will review it.</span>;
  if (!open) return <button className="linkish small" onClick={() => setOpen(true)}>Ask for another look</button>;
  return (
    <form className="stack" style={{ ['--s' as any]: '6px', minWidth: 220 }} onSubmit={async (e) => { e.preventDefault(); try { await api('/api/appeals', { activityId: id, message: msg }); setSent(true); } catch (x) { setErr((x as Error).message); } }}>
      <textarea aria-label="What should the reviewer know?" value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="What should the reviewer know?" />
      <button className="btn small">Send</button>{err && <span role="alert" className="small">{err}</span>}
    </form>
  );
}

export function ClaimButton({ id, status, code }: { id: string; status: string; code: string | null }) {
  const [c, setC] = useState<string | null>(code);
  if (c) return <span className="small">Code: <b>{c}</b></span>;
  if (status !== 'issued') return <span className="small muted">{status}</span>;
  return <button className="btn small" onClick={async () => { const r = await api<any>('/api/rewards/claim', { fulfillmentId: id }); setC(r.code ?? 'claimed'); }}>Claim</button>;
}
