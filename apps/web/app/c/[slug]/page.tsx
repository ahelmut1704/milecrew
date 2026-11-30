import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { brand, formatGoal, formatMoney, formatDistance, formatInstant } from '@milecrew/core';
import { tx, views, AppError } from '@milecrew/server';
import { FinishTape, ModeChip, ViewChip, FeeBreakdown, GoalRange, ChallengeCard } from '@/components/ui';
import { Countdown, LocalTime, ZoneName } from '@/components/LocalTime';
import { InviteButton, OpenInApp } from '@/components/ClientBits';
import { Markdown } from '@/lib/md';
import { getActor, viewerPrefs } from '@/lib/session';

type P = { params: Promise<{ slug: string }>; searchParams: Promise<{ invite?: string; ref?: string }> };
export const dynamic = 'force-dynamic';

async function load(slug: string, invite?: string) {
  const actor = await getActor().catch(() => null);
  try {
    return { actor, c: await tx('service', (db) => views.publicChallenge(db, slug, { actor, inviteCode: invite ?? null })) };
  } catch (e) {
    if (e instanceof AppError && e.code === 'not_found') return { actor, c: null };
    throw e;
  }
}

export async function generateMetadata({ params, searchParams }: P): Promise<Metadata> {
  const { slug } = await params;
  const { invite } = await searchParams;
  const { c } = await load(slug, invite);
  if (!c) return { title: 'Challenge not found', robots: { index: false } };
  const isPrivate = c.visibility === 'private';
  const desc = `${c.host.name} · ${c.mode === 'free' ? 'Free' : c.mode} weekly challenge · ends ${formatInstant(c.endAt, c.timeZone, 'en-GB', { withZone: true })}`;
  return {
    title: c.title, description: isPrivate ? 'You’ve been invited to a private crew challenge.' : desc,
    alternates: { canonical: `/c/${c.slug}` },
    robots: isPrivate || c.isTest ? { index: false, follow: false } : undefined,
    openGraph: { title: c.title, description: isPrivate ? 'Private crew challenge' : desc, images: [`/api/og/challenge/${c.slug}${invite ? `?invite=${encodeURIComponent(invite)}` : ''}`] },
  };
}

export default async function ChallengePage({ params, searchParams }: P) {
  const { slug } = await params;
  const { invite } = await searchParams;
  const { actor, c } = await load(slug, invite);
  if (!c) notFound();
  const prefs = await viewerPrefs(actor);
  const { units: unit, locale } = prefs;
  const e = c.enrollment;
  const canJoin = !e && c.view === 'open';
  const joinHref = `/c/${c.slug}/join${invite ? `?invite=${encodeURIComponent(invite)}` : ''}`;
  const crew = e ? await tx(actor!, (db) => views.crewProgress(db, actor!, c.id)).catch(() => []) : [];
  const alt = !canJoin && !e ? (await tx(null, (db) => views.listPublicChallenges(db))).find((x) => x.slug !== c.slug && x.mode === 'free') : null;
  const sourcesLabel = c.acceptedSources.map((s) => ({ gps_app: 'In-app GPS', manual: 'Self-reported (labelled)', evidence: 'Evidence upload (reviewed)' } as any)[s] ?? s).join(' · ');

  return (
    <>
      {c.isTest && <div className="test-banner">Sandbox · test data · no real money moves</div>}
      <div className="wrap" style={{ paddingTop: 28 }}>
        <div className="stack" style={{ ['--s' as any]: '12px' }}>
          <div className="row"><Link className="eyebrow" href={`/h/${c.host.slug}`}>{c.host.name}</Link><ModeChip mode={c.mode} /><ViewChip view={c.view} />{c.visibility === 'private' && <span className="chip">Private crew</span>}</div>
          <h1>{c.title}</h1>
          {c.brief && <p className="lede">{c.brief}</p>}
        </div>

        <div className="grid grid-main" style={{ marginTop: 28 }}>
          <div className="stack" style={{ ['--s' as any]: '20px' }}>
            {e && (
              <section className="card stack" aria-labelledby="my-week">
                <div className="spread"><h2 id="my-week" style={{ fontSize: 24 }}>Your week</h2><span className="eyebrow">Goal {formatGoal(e.goalM, unit, locale)}</span></div>
                <div className="big-stat">{formatDistance(e.approvedM, unit, locale, { withUnit: false })}<small>{unit} of {formatGoal(e.goalM, unit, locale)}</small></div>
                <FinishTape approvedM={e.approvedM} pendingM={e.pendingM} goalM={e.goalM} unit={unit} locale={locale} />
                {e.pendingM > 0 && <p className="small notice warn" style={{ margin: 0 }}>Your run is under review. It will count if it meets the challenge rules.</p>}
                {e.status === 'registered' && c.mode === 'paid' && <div className="notice tape">Your entry isn’t paid yet. <Link href={`/me/checkout/${e.id}`}>Finish test-money checkout →</Link></div>}
                {c.view === 'completed' || c.view === 'missed' ? (
                  <div className="row"><Link className="btn tape" href={`/me/result/${e.id}`}>See result & share</Link>{c.next && <Link className="btn ghost" href={`/c/${c.next.slug}`}>Join next week</Link>}</div>
                ) : (
                  <div className="row"><OpenInApp path={`/c/${c.slug}`} label="Record a run in the app" />{c.acceptedSources.includes('manual') && <Link className="btn ghost small" href={`/me/log?c=${c.slug}`}>Log a run manually</Link>}</div>
                )}
              </section>
            )}

            {!e && c.view === 'cancelled' && <div className="notice bad">This challenge was cancelled. Any entry was refunded in full.</div>}
            {!e && c.view === 'closed_to_entry' && <div className="notice">Entry to this challenge is closed.</div>}

            <section className="card stack" aria-labelledby="facts">
              <h2 id="facts" className="sr-only">Challenge details</h2>
              <div className="spread">
                <div><div className="eyebrow">{new Date(c.startAt) > new Date() ? 'Starts in' : 'Time left'}</div><div style={{ fontSize: 48 }}><Countdown until={new Date(c.startAt) > new Date() ? c.startAt : c.endAt} /></div></div>
                {canJoin && <Link className="btn tape" href={joinHref}>{c.mode === 'paid' ? 'Enter (test money)' : 'Join this challenge'}</Link>}
              </div>
              <dl className="kv">
                <dt>Starts</dt><dd><LocalTime iso={c.startAt} hostTz={c.timeZone} locale={locale} /></dd>
                <dt>Ends</dt><dd><LocalTime iso={c.endAt} hostTz={c.timeZone} locale={locale} /> <span className="muted small">(end is exclusive)</span></dd>
                <dt>Shown in</dt><dd className="small"><ZoneName iso={c.endAt} hostTz={c.timeZone} /> · host time {formatInstant(c.endAt, c.timeZone, locale, { withZone: true })}</dd>
                <dt>Goal</dt><dd>{c.mode === 'paid' ? 'One shared goal: ' : 'Choose: '}<GoalRange goals={c.goalOptions.map((g) => g.distanceM)} unit={unit} locale={locale} />{c.goalOptions.length > 1 && <span className="muted"> ({c.goalOptions.map((g) => formatGoal(g.distanceM, unit, locale)).join(', ')})</span>}</dd>
                <dt>Format</dt><dd>One-week distance. Finish = reach your goal. No prize for further or faster.</dd>
                <dt>Runs that count</dt><dd>{sourcesLabel}</dd>
                <dt>Late entry</dt><dd>{c.lateEntry ? 'Yes — only runs after you join count' : 'No — entry closes at the start'}</dd>
                <dt>Upload grace</dt><dd>{Math.round(c.graceMinutes / 60)} h after the end, for runs recorded during the window</dd>
                <dt>Privacy</dt><dd>Your crew sees your name and progress %. Routes are never shown.</dd>
                <dt>Eligibility</dt><dd>{c.mode === 'free' ? 'Adults, anywhere we operate.' : c.mode === 'paid' ? 'Adults in markets where the sandbox is enabled. Checked when you join and at checkout.' : 'Anyone can join; the reward depends on your country and is confirmed before you join.'}</dd>
                <dt>Crew</dt><dd>{c.runnerCount} {c.runnerCount === 1 ? 'runner' : 'runners'}{c.finishedCount > 0 ? ` · ${c.finishedCount} finished` : ''}</dd>
              </dl>
            </section>

            {c.pool && <section className="stack"><h2 style={{ fontSize: 24 }}>Entry and payout</h2><FeeBreakdown pool={c.pool} locale={locale} /></section>}
            {c.campaign && c.mode === 'sponsor' && (
              <section className="card flat stack">
                <h2 style={{ fontSize: 24 }}>Sponsor reward</h2>
                {c.campaign.isTest && <span className="chip test">Demo sponsor · test codes</span>}
                <dl className="kv">
                  <dt>Sponsor</dt><dd>{c.campaign.sponsor}</dd>
                  <dt>Reward</dt><dd>{c.campaign.reward}</dd>
                  <dt>Who gets it</dt><dd>{c.campaign.allocation === 'first_finishers' ? `The first ${c.campaign.quantity} eligible runners to clear the goal with approved GPS runs` : c.campaign.allocation === 'reserved_at_join' ? `Reserved for the first ${c.campaign.quantity} eligible runners to join` : 'Every eligible finisher'}</dd>
                  {c.campaign.remaining != null && <><dt>Left</dt><dd>{c.campaign.remaining} of {c.campaign.quantity}</dd></>}
                  <dt>Availability</dt><dd>Only where rewards are approved for your country. You can always join without the reward.</dd>
                </dl>
                {e && <p className="small" style={{ margin: 0 }}>{e.rewardEligible ? '✓ You’re eligible for this reward if you finish.' : '○ The reward isn’t available in your country. Your challenge still counts.'}</p>}
              </section>
            )}
            {c.campaign && c.mode === 'cause' && (
              <section className="card flat stack">
                <h2 style={{ fontSize: 24 }}>Where the money goes</h2>
                {c.campaign.isTest && <span className="chip test">Demo sponsor & beneficiary</span>}
                <p style={{ margin: 0 }}><b>{c.campaign.sponsor}</b> commits {formatMoney(c.campaign.rateMinor ?? 0, c.campaign.currency ?? 'USD', locale, { showCode: true })} to <b>{c.campaign.beneficiary}</b> for each runner who clears their goal, up to {formatMoney(c.campaign.capMinor ?? 0, c.campaign.currency ?? 'USD', locale, { showCode: true })}. Runners pay nothing.</p>
                <dl className="kv">
                  <dt>Projected</dt><dd>{formatMoney(c.campaign.projectedMinor ?? 0, c.campaign.currency ?? 'USD', locale, { showCode: true })} <span className="muted small">if current finishers hold</span></dd>
                  <dt>Confirmed obligation</dt><dd>{formatMoney(c.campaign.confirmedMinor, c.campaign.currency ?? 'USD', locale, { showCode: true })} <span className="muted small">after results are final</span></dd>
                  <dt>Sent</dt><dd>{formatMoney(c.campaign.sentMinor, c.campaign.currency ?? 'USD', locale, { showCode: true })}</dd>
                  <dt>Beneficiary confirmed</dt><dd>{c.campaign.beneficiaryConfirmed ? <>Yes{c.campaign.receiptUrl && <> · <a href={c.campaign.receiptUrl}>receipt</a></>}</> : 'Not yet'}</dd>
                </dl>
              </section>
            )}

            {c.rule && (
              <details className="card flat rules" id="rules">
                <summary>Full rules · version {c.rule.version}</summary>
                <Markdown source={c.rule.bodyMd} />
                <p className="tiny muted">Published {formatInstant(c.rule.publishedAt, c.timeZone, locale, { withZone: true })}. The version you accept is saved with your entry.</p>
              </details>
            )}
          </div>

          <aside className="stack" style={{ ['--s' as any]: '20px' }}>
            {e && crew.length > 0 && (
              <section className="card flat">
                <div className="spread" style={{ marginBottom: 8 }}><h3>Crew</h3><span className="small muted">{crew.filter((x) => x.finished).length}/{crew.length} finished</span></div>
                <ul className="crew-list">
                  {crew.map((m, i) => (
                    <li key={i}><span>{m.name}{m.isMe && <span className="muted"> (you)</span>}</span><span className="small">{m.finished ? '✓ Finished' : `${m.pct}%`}</span><div className="crew-bar" aria-hidden="true"><div style={{ width: `${m.pct}%` }} /></div></li>
                  ))}
                </ul>
              </section>
            )}
            {e && <InviteButton slug={c.slug} />}
            {!e && canJoin && (
              <div className="card stack">
                <h3>{c.mode === 'paid' ? 'Ready to enter?' : 'How far do you want to run this week?'}</h3>
                <p className="small muted" style={{ margin: 0 }}>Start whenever you’re ready. Your crew has until <LocalTime iso={c.endAt} hostTz={c.timeZone} locale={locale} />.</p>
                <Link className="btn tape block" href={joinHref}>{c.mode === 'paid' ? 'Enter (test money)' : 'Pick a goal & join'}</Link>
                <OpenInApp path={`/c/${c.slug}${invite ? `?invite=${invite}` : ''}`} label="Open in the app" ghost />
              </div>
            )}
            {c.next && <Link href={`/c/${c.next.slug}`} className="card flat" style={{ textDecoration: 'none' }}><span className="eyebrow">Next week</span><h3 style={{ marginTop: 4 }}>{c.next.title}</h3><span className="small muted">Starts <LocalTime iso={c.next.startAt} hostTz={c.timeZone} locale={locale} /></span></Link>}
            {alt && <div className="stack"><span className="eyebrow">Open now instead</span><ChallengeCard c={alt} unit={unit} locale={locale} /></div>}
          </aside>
        </div>
      </div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(c.visibility === 'public' && !c.isTest ? { '@context': 'https://schema.org', '@type': 'Event', name: c.title, startDate: c.startAt, endDate: c.endAt, eventAttendanceMode: 'https://schema.org/OnlineEventAttendanceMode', organizer: { '@type': 'Organization', name: c.host.name }, isAccessibleForFree: c.mode !== 'paid', url: `${brand.webUrl}/c/${c.slug}` } : {}).replace(/</g, '\\u003c') }} />
    </>
  );
}
