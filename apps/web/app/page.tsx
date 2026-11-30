import Link from 'next/link';
import { brand, formatGoal } from '@milecrew/core';
import { tx, views } from '@milecrew/server';
import { ChallengeCard, ModeChip } from '@/components/ui';
import { Countdown, LocalTime } from '@/components/LocalTime';
import { viewerPrefs } from '@/lib/session';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const prefs = await viewerPrefs(null);
  const list = await tx(null, (db) => views.listPublicChallenges(db));
  const free = list.filter((c) => c.mode === 'free' && !c.is_test);
  const next = free.find((c) => new Date(c.start_at) <= new Date()) ?? free[0];
  return (
    <>
      <section className="hero">
        <div className="wrap grid grid-main">
          <div className="stack" style={{ ['--s' as any]: '20px' }}>
            <span className="eyebrow">Weekly running challenges · worldwide</span>
            <h1>One week.<br />Your distance.<br /><span className="tape-word">Your crew.</span></h1>
            <p className="lede">Pick a distance you’ll actually run. Join a crew from anywhere. Everyone shares one deadline — you finish at your own pace.</p>
            <div className="row">
              {next ? <Link className="btn tape" href={`/c/${next.slug}`}>Join this week’s challenge</Link> : <Link className="btn tape" href="/challenges">See challenges</Link>}
              <Link className="btn ghost" href="/help/how-challenges-work">How it works</Link>
            </div>
          </div>
          {next && (
            <div className="card inverse hero-board stack" aria-label="This week’s public challenge">
              <div className="spread"><span className="eyebrow" style={{ color: 'var(--paper-deep)' }}>{next.host_name}</span><span className="chip" style={{ color: 'var(--paper)' }}>Live</span></div>
              <h2 style={{ fontSize: 34 }}>{next.title}</h2>
              <div>
                <div className="eyebrow" style={{ color: 'var(--paper-deep)' }}>Time left</div>
                <div style={{ fontSize: 56 }}><Countdown until={new Date(next.end_at).toISOString()} /></div>
                <div className="small" style={{ opacity: 0.8 }}>Deadline <LocalTime iso={new Date(next.end_at).toISOString()} hostTz={next.host_time_zone} locale={prefs.locale} /></div>
              </div>
              <div>
                <div className="eyebrow" style={{ color: 'var(--paper-deep)', marginBottom: 8 }}>Pick a goal</div>
                <div className="row">{(next.goals ?? []).map((g: number) => <span key={g} className="chip" style={{ color: 'var(--paper)', fontSize: 14 }}>{formatGoal(g, prefs.units, prefs.locale)}</span>)}</div>
              </div>
              <Link className="btn tape block" href={`/c/${next.slug}`}>Join — it’s free</Link>
            </div>
          )}
        </div>
      </section>

      <section className="wrap" style={{ marginTop: 40 }}>
        <div className="grid grid-3">
          {[
            ['01', 'Choose a realistic goal', '5 km or 40 km — pick what fits a normal week. It’s locked in when you join.'],
            ['02', 'Run whenever, wherever', 'Record with your phone’s GPS. Your crew sees progress, never your route.'],
            ['03', 'Finish, share, go again', 'See your result Sunday night. Share a card. Next week starts fresh.'],
          ].map(([n, t, d]) => (
            <div key={n} className="card flat stack" style={{ ['--s' as any]: '8px' }}>
              <span className="num" style={{ fontSize: 44, color: 'var(--tape)' }}>{n}</span><h3>{t}</h3><p className="muted small" style={{ margin: 0 }}>{d}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="wrap stack" style={{ marginTop: 56 }}>
        <div className="spread"><h2>Open now</h2><Link href="/challenges">All challenges →</Link></div>
        <div className="grid grid-3">{list.slice(0, 6).map((c) => <ChallengeCard key={c.id} c={c} unit={prefs.units} locale={prefs.locale} />)}</div>
      </section>

      <section className="wrap" style={{ marginTop: 56 }}>
        <div className="grid grid-2">
          <div className="card stack">
            <span className="eyebrow">For creators, clubs and friend groups</span>
            <h2>Give your people a finish line</h2>
            <p className="muted">Start from a preset, share one link, and see how many people ran — without seeing anyone’s route.</p>
            <Link className="btn ghost" href="/host">Host a challenge</Link>
          </div>
          <div className="card flat stack">
            <span className="eyebrow">What’s free, what isn’t</span>
            <div className="row"><ModeChip mode="free" /><span className="small">Free everywhere we operate.</span></div>
            <div className="row"><ModeChip mode="sponsor" /><span className="small">Perks only where approved for your country.</span></div>
            <div className="row"><ModeChip mode="cause" /><span className="small">Sponsors give to a named beneficiary.</span></div>
            <div className="row"><ModeChip mode="paid" /><span className="small">A sandbox with test money. No real-money pools today.</span></div>
          </div>
        </div>
      </section>
      <p className="wrap tiny muted" style={{ marginTop: 24 }}>{brand.name} shows dates in your own time zone. Data on this page is live from the challenge schedule.</p>
    </>
  );
}
