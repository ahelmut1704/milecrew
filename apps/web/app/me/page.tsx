import Link from 'next/link';
import { redirect } from 'next/navigation';
import { formatDistance, formatGoal, formatInstant } from '@milecrew/core';
import { tx, enrollments, activities, finalize, one } from '@milecrew/server';
import { getActor, viewerPrefs } from '@/lib/session';
import { FinishTape, ModeChip } from '@/components/ui';
import { Countdown } from '@/components/LocalTime';
import { OpenInApp, SignOutButton } from '@/components/ClientBits';
import { ProfileForm, DangerZone, AppealButton, ClaimButton } from './MeClient';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'My week', robots: { index: false } };

export default async function Me() {
  const actor = await getActor();
  if (!actor) redirect('/signin?next=/me');
  const prefs = await viewerPrefs(actor);
  const { units: u, locale } = prefs;
  const tz = prefs.timeZone ?? 'UTC';
  const [ens, acts, rewards, profile] = await tx(actor, async (db) => [
    await enrollments.myEnrollments(db, actor), await activities.myActivities(db, actor), await finalize.myRewards(db, actor),
    await one<any>(db, `select p.*, n.reminders, n.marketing, n.quiet_start_hour, n.quiet_end_hour, u.email from profiles p join users u on u.id=p.user_id left join notification_preferences n on n.user_id=p.user_id where p.user_id=$1`, [actor.userId]),
  ] as const);
  const live = ens.filter((e: any) => ['published', 'active'].includes(e.c_status) && ['active', 'registered'].includes(e.status));
  const past = ens.filter((e: any) => !live.includes(e));
  const focus = live[0];
  return (
    <div className="wrap stack" style={{ paddingTop: 28, ['--s' as any]: '28px' }}>
      <div className="spread"><div><span className="eyebrow">Hi {profile.display_name}</span><h1 style={{ fontSize: 48 }}>My week</h1></div><SignOutButton /></div>

      {focus ? (
        <section className="card stack" aria-label="Current commitment">
          <div className="spread"><Link href={`/c/${focus.slug}`} className="eyebrow">{focus.host_name} · {focus.title}</Link><ModeChip mode={focus.mode} /></div>
          <div className="grid grid-2">
            <div>
              <div className="eyebrow">Committed</div>
              <div className="big-stat">{formatDistance(focus.approved_m, u, locale, { withUnit: false })}<small>/ {formatGoal(focus.goal_m, u, locale)}</small></div>
            </div>
            <div>
              <div className="eyebrow">{new Date(focus.start_at) > new Date() ? 'Starts in' : 'Time left'}</div>
              <div style={{ fontSize: 56 }}><Countdown until={new Date(new Date(focus.start_at) > new Date() ? focus.start_at : focus.end_at).toISOString()} /></div>
              <div className="small muted">Until {formatInstant(focus.end_at, tz, locale, { withZone: true })}</div>
            </div>
          </div>
          <FinishTape approvedM={focus.approved_m} pendingM={focus.pending_m} goalM={focus.goal_m} unit={u} locale={locale} />
          <div className="spread">
            <span className="small">{focus.approved_m >= focus.goal_m ? '✓ Goal cleared. Anything more is a bonus for you, not a score.' : `${formatDistance(focus.goal_m - focus.approved_m, u, locale)} to go`} · {focus.crew_done}/{focus.crew_total} in your crew finished</span>
            {focus.status === 'registered' ? <Link className="btn tape small" href={`/me/checkout/${focus.id}`}>Finish test checkout</Link> : <OpenInApp path={`/c/${focus.slug}`} label="Start a run in the app" />}
          </div>
        </section>
      ) : (
        <div className="card stack"><h2>No challenge this week yet</h2><p className="muted" style={{ margin: 0 }}>Pick a distance and a deadline. It’s free.</p><Link className="btn tape" href="/challenges">Find a challenge</Link></div>
      )}

      {live.length > 1 && <section className="stack"><h2 style={{ fontSize: 24 }}>Also this week</h2>{live.slice(1).map((e: any) => <Link key={e.id} href={`/c/${e.slug}`} className="card flat spread" style={{ textDecoration: 'none' }}><b>{e.title}</b><span>{formatDistance(e.approved_m, u, locale)} / {formatGoal(e.goal_m, u, locale)}</span></Link>)}</section>}

      {rewards.length > 0 && <section className="stack"><h2 style={{ fontSize: 24 }}>Rewards</h2>{rewards.map((r: any) => <div key={r.id} className="card flat spread"><span><b>{r.reward_description}</b> · {r.sponsor}{r.is_test && <span className="chip test" style={{ marginLeft: 8 }}>Test</span>}</span><ClaimButton id={r.id} status={r.status} code={r.status === 'claimed' ? r.code : null} /></div>)}</section>}

      <section className="stack">
        <h2 style={{ fontSize: 24 }}>Your runs</h2>
        {acts.length === 0 ? <p className="muted">No runs yet. Your first one counts the most.</p> : (
          <div className="table-wrap"><table>
            <thead><tr><th>When</th><th>Source</th><th className="num">Distance</th><th>Status</th><th></th></tr></thead>
            <tbody>{acts.map((a: any) => (
              <tr key={a.id}>
                <td>{formatInstant(a.startedAt, tz, locale)}</td>
                <td>{({ gps_app: 'GPS', manual: 'Self-reported', evidence: 'Evidence', simulated: 'Simulated', staff_seed: 'Demo' } as any)[a.source]}{a.recordedOffline && <span className="muted tiny"> · synced later</span>}</td>
                <td className="num">{formatDistance(a.distanceM, u, locale)}</td>
                <td>{a.status === 'accepted' ? '✓ Counted' : a.status === 'pending_review' ? '… Under review' : a.status === 'rejected' ? `✕ Not counted${a.statusReason ? ` (${a.statusReason.replace(/_/g, ' ')})` : ''}` : 'Syncing'}</td>
                <td>{a.status === 'rejected' && (a.appealStatus ? <span className="small muted">Appeal {a.appealStatus === 'open' ? 'sent' : a.appealStatus}</span> : <AppealButton id={a.id} />)}</td>
              </tr>))}</tbody>
          </table></div>
        )}
      </section>

      {past.length > 0 && <section className="stack"><h2 style={{ fontSize: 24 }}>Past weeks</h2><div className="grid grid-3">{past.map((e: any) => (
        <Link key={e.id} href={`/me/result/${e.id}`} className="card flat stack" style={{ textDecoration: 'none', ['--s' as any]: '6px' }}>
          <span className="eyebrow">{e.title}</span><span className="num" style={{ fontSize: 40 }}>{formatDistance(e.approved_m, u, locale)}</span>
          <span className="small">{e.status === 'completed' ? '✓ Goal cleared' : e.status === 'missed' ? `Goal was ${formatGoal(e.goal_m, u, locale)}` : e.status === 'cancelled' ? 'Cancelled' : 'Awaiting results'}</span>
        </Link>))}</div></section>}

      <section className="grid grid-2">
        <ProfileForm profile={{ displayName: profile.display_name, locale: profile.locale, units: profile.units, timeZone: profile.time_zone, residenceCountry: profile.residence_country, reminders: profile.reminders, marketing: profile.marketing, quietStartHour: profile.quiet_start_hour, quietEndHour: profile.quiet_end_hour, email: profile.email }} />
        <DangerZone />
      </section>
    </div>
  );
}
