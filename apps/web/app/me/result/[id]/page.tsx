import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { formatDistance, formatGoal } from '@milecrew/core';
import { tx, one, views } from '@milecrew/server';
import { getActor, viewerPrefs } from '@/lib/session';
import { shareToken } from '@/lib/share';
import { FinishTape } from '@/components/ui';
import { SharePanel } from './SharePanel';

export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false }, title: 'Your result' };

export default async function Result({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await getActor();
  if (!actor) redirect('/signin');
  const prefs = await viewerPrefs(actor);
  const e = await tx(actor, (db) => one<any>(db, `select e.*, c.title, c.slug, c.visibility, c.status c_status, c.series_key, c.id cid,
      coalesce((select sum(credited_m) from challenge_credits cc where cc.enrollment_id=e.id and cc.status='approved'),0)::int approved_m,
      coalesce((select sum(credited_m) from challenge_credits cc where cc.enrollment_id=e.id and cc.status='provisional'),0)::int pending_m
    from enrollments e join challenges c on c.id=e.challenge_id where e.id=$1 and e.user_id=$2`, [id, actor.userId]));
  if (!e) notFound();
  const pub = await tx('service', (db) => views.publicChallenge(db, e.slug, { actor }));
  const { units: u, locale } = prefs;
  const cleared = e.approved_m >= e.goal_m;
  const final = e.c_status === 'finalized';
  return (
    <div className="wrap stack" style={{ paddingTop: 28, ['--s' as any]: '24px' }}>
      <div><span className="eyebrow">{e.title}</span><h1 style={{ fontSize: 56 }}>{final ? (cleared ? 'Week complete' : 'Week finished') : 'Your week so far'}</h1></div>
      <div className="grid grid-main">
        <div className="stack">
          <div className="card stack">
            <div className="big-stat">{formatDistance(e.approved_m, u, locale, { withUnit: false })}<small>{u}</small></div>
            <p style={{ margin: 0, fontSize: 18 }}>{cleared ? `You ran ${formatDistance(e.approved_m, u, locale)}. Goal: ${formatGoal(e.goal_m, u, locale)}.` : `You ran ${formatDistance(e.approved_m, u, locale)} this week. That still counts as showing up.`}</p>
            <FinishTape approvedM={e.approved_m} pendingM={e.pending_m} goalM={e.goal_m} unit={u} locale={locale} />
            {!final && <p className="small muted" style={{ margin: 0 }}>Results become final after the upload grace period and any reviews.</p>}
          </div>
          {!cleared && final && <div className="notice">A new week starts fresh. Want to pick a goal that fits next week? You can choose a smaller distance — finishing matters more than the number.</div>}
          <div className="row">
            {pub.next ? <Link className="btn tape" href={`/c/${pub.next.slug}/join`}>Join next week</Link> : <Link className="btn tape" href="/challenges">Find next week’s challenge</Link>}
            <Link className="btn ghost" href={`/c/${e.slug}`}>Challenge page</Link>
          </div>
          <p className="tiny muted">Joining next week is never automatic, and paid challenges always need a fresh entry.</p>
        </div>
        <SharePanel token={shareToken(e.id)} slug={e.slug} isPublic={e.visibility === 'public'} />
      </div>
    </div>
  );
}
