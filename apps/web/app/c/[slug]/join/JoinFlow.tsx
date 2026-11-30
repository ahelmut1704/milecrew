'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { formatGoal, formatInstant, formatMoney, parseDistanceInput, type DistanceUnit } from '@milecrew/core';
import { EmailSignIn } from '@/components/EmailSignIn';
import { api, OpenInApp, InviteButton } from '@/components/ClientBits';

type C = { id: string; slug: string; mode: string; endAt: string; timeZone: string; goalOptions: { id: string; distanceM: number }[]; ruleVersion: number; lateEntry: boolean; started: boolean; open: boolean; pool: any; campaign: { sponsor: string; reward: string } | null };
const COUNTRIES = [['GB', 'United Kingdom'], ['US', 'United States'], ['DE', 'Germany'], ['MX', 'Mexico'], ['AU', 'Australia'], ['CA', 'Canada'], ['FR', 'France'], ['ES', 'Spain'], ['IE', 'Ireland'], ['NL', 'Netherlands'], ['JP', 'Japan'], ['IN', 'India'], ['BR', 'Brazil'], ['ZA', 'South Africa'], ['NZ', 'New Zealand']];

export function JoinFlow({ signedIn, challenge: c, prefs, residence, invite, devHint }: { signedIn: boolean; challenge: C; prefs: { units: DistanceUnit; locale: string }; residence: string | null; invite: string | null; devHint: boolean }) {
  const router = useRouter();
  const [goalId, setGoalId] = useState<string | null>(c.goalOptions.length === 1 ? c.goalOptions[0].id : null);
  const [custom, setCustom] = useState('');
  const [accept, setAccept] = useState(false);
  const [country, setCountry] = useState(residence ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ message: string; code?: string } | null>(null);
  const [done, setDone] = useState(false);
  const [tz, setTz] = useState(c.timeZone);
  useEffect(() => { try { setTz(Intl.DateTimeFormat().resolvedOptions().timeZone); } catch { /* keep host zone */ } }, []);

  if (!signedIn) {
    return (
      <div className="card stack" style={{ marginTop: 24 }}>
        <h2 style={{ fontSize: 26 }}>Sign in to join</h2>
        <p className="muted small" style={{ margin: 0 }}>We only need your email to save your goal and progress. {invite ? 'Your invite is kept.' : ''}</p>
        <EmailSignIn onDone={() => router.refresh()} devHint={devHint} />
      </div>
    );
  }
  if (!c.open) return <div className="notice" style={{ marginTop: 24 }}>Entry to this challenge is closed. <Link href="/challenges">See open challenges</Link></div>;

  const customParsed = custom ? parseDistanceInput(custom, prefs.locale, prefs.units) : null;
  const goalReady = !!goalId || (customParsed?.ok && customParsed.meters >= 1000);
  const ready = goalReady && accept && (c.mode !== 'paid' || country);
  const deadline = formatInstant(c.endAt, tz, prefs.locale, { withZone: true });

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      if (c.mode === 'paid' && country && country !== residence) await api('/api/me', { residenceCountry: country }, 'PATCH');
      const ref = document.cookie.match(/(?:^|; )mc_ref=([^;]+)/)?.[1];
      const r = await api<{ enrollmentId: string; needsPayment: boolean }>('/api/enrollments', {
        challengeId: c.id, goalOptionId: goalId ?? undefined, customGoalM: !goalId && customParsed?.ok ? customParsed.meters : undefined,
        acceptedRuleVersion: c.ruleVersion, inviteCode: invite ?? undefined, attributionCode: ref ?? undefined,
      });
      if (r.needsPayment) { router.push(`/me/checkout/${r.enrollmentId}`); return; }
      setDone(true);
    } catch (x: any) {
      setErr({ message: x.message, code: x.code });
    } finally { setBusy(false); }
  }

  if (done) {
    return (
      <div className="stack" style={{ marginTop: 24, ['--s' as any]: '16px' }}>
        <div className="card inverse stack">
          <span className="eyebrow" style={{ color: 'var(--paper-deep)' }}>✓ Joined</span>
          <h2 style={{ fontSize: 40 }}>You’re in.</h2>
          <p style={{ margin: 0 }}>Start whenever you’re ready. Your crew has until {deadline}.</p>
        </div>
        <div className="row"><OpenInApp path={`/c/${c.slug}`} label="Open the app to record a run" /><Link className="btn ghost small" href={`/c/${c.slug}`}>Back to the challenge</Link></div>
        <InviteButton slug={c.slug} />
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="stack" style={{ marginTop: 24, ['--s' as any]: '24px' }}>
      <fieldset style={{ border: 0, padding: 0, margin: 0 }} className="stack">
        <legend><h2 style={{ fontSize: 28 }}>{c.mode === 'paid' ? 'The goal this week' : 'How far do you want to run this week?'}</h2></legend>
        <p className="muted" style={{ margin: '4px 0 12px' }}>Start whenever you’re ready. Your crew has until <b>{deadline}</b>.{c.started && c.lateEntry ? ' Joining late? Only runs after you join count.' : ''}</p>
        <div className="goal-options" role="radiogroup">
          {c.goalOptions.map((g) => (
            <label key={g.id} className="goal-option">
              <input type="radio" name="goal" value={g.id} checked={goalId === g.id} onChange={() => { setGoalId(g.id); setCustom(''); }} />
              <span><b>{formatGoal(g.distanceM, prefs.units, prefs.locale).split(' ')[0]}</b>{prefs.units}<em className="tiny" style={{ fontStyle: 'normal', opacity: 0.7 }}>{formatGoal(g.distanceM, prefs.units === 'km' ? 'mi' : 'km', prefs.locale)}</em></span>
            </label>
          ))}
        </div>
        {c.mode === 'free' && (
          <div style={{ marginTop: 12, maxWidth: 260 }}>
            <label htmlFor="custom">Something else ({prefs.units})</label>
            <input id="custom" inputMode="decimal" placeholder={prefs.locale.startsWith('de') ? 'z. B. 7,5' : 'e.g. 7.5'} value={custom} onChange={(e) => { setCustom(e.target.value); setGoalId(null); }} aria-invalid={customParsed ? !customParsed.ok : undefined} />
            {customParsed && !customParsed.ok && <p className="small" role="alert" style={{ color: 'var(--bad)' }}>Enter a distance like {prefs.locale.startsWith('de') ? '7,5' : '7.5'}.</p>}
          </div>
        )}
      </fieldset>

      {c.mode === 'paid' && (
        <div className="stack" style={{ ['--s' as any]: '12px' }}>
          <div className="test-banner" style={{ borderRadius: 10 }}>Sandbox · test money only</div>
          <p style={{ margin: 0 }}>Entry {formatMoney(c.pool.entryMinor, c.pool.currency, prefs.locale, { showCode: true })}. Clear the goal: entry back + equal share of forfeited entries after a {(c.pool.feeBps / 100).toFixed(0)}% fee on forfeits. Miss it: entry forfeited. Nobody finishes or cancelled: full refund.</p>
          <div style={{ maxWidth: 320 }}>
            <label htmlFor="country">Country you live in</label>
            <select id="country" required value={country} onChange={(e) => setCountry(e.target.value)}>
              <option value="">Choose…</option>
              {COUNTRIES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <p className="tiny muted">Used only to check where paid entry is offered. We never guess it from your language or time zone.</p>
          </div>
        </div>
      )}
      {c.campaign && <div className="notice tape small">Sponsor reward: {c.campaign.reward} from {c.campaign.sponsor}. Availability depends on your country; you’ll see it on the challenge after joining.</div>}

      <label className="check"><input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} /> <span>I’ve read the <a href={`/c/${c.slug}#rules`} target="_blank">rules (version {c.ruleVersion})</a>. My goal is saved for this week.</span></label>

      {err && (
        <div className={`notice ${err.code === 'unavailable_in_market' ? 'warn' : 'bad'}`} role="alert">
          {err.message}{err.code === 'unavailable_in_market' && <> — <Link href="/challenges">free challenges are open to you</Link>.</>}
          {err.code === 'conflict' && /Rules/.test(err.message) && <> <button type="button" className="linkish" onClick={() => router.refresh()}>Reload the rules</button></>}
        </div>
      )}
      <button className="btn tape block" disabled={!ready || busy}>{busy ? 'Joining…' : c.mode === 'paid' ? 'Continue to test checkout' : 'Join the challenge'}</button>
    </form>
  );
}
