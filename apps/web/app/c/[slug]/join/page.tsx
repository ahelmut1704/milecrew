import { notFound, redirect } from 'next/navigation';
import { tx, views, one, AppError, env } from '@milecrew/server';
import { getActor, viewerPrefs } from '@/lib/session';
import { JoinFlow } from './JoinFlow';
import { ModeChip } from '@/components/ui';

export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false }, title: 'Join' };

export default async function JoinPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ invite?: string }> }) {
  const { slug } = await params;
  const { invite } = await searchParams;
  const actor = await getActor();
  let c;
  try { c = await tx('service', (db) => views.publicChallenge(db, slug, { actor, inviteCode: invite ?? null })); }
  catch (e) { if (e instanceof AppError && e.code === 'not_found') notFound(); throw e; }
  if (c.enrollment) redirect(`/c/${c.slug}`);
  const prefs = await viewerPrefs(actor);
  const profile = actor ? await tx(actor, (db) => one<any>(db, 'select residence_country from profiles where user_id=$1', [actor.userId])) : null;
  return (
    <div className="wrap" style={{ paddingTop: 28, maxWidth: 720 }}>
      <div className="row" style={{ marginBottom: 8 }}><span className="eyebrow">{c.host.name}</span><ModeChip mode={c.mode} /></div>
      <h1 style={{ fontSize: 'clamp(32px,6vw,56px)' }}>{c.title}</h1>
      <JoinFlow
        signedIn={!!actor} devHint={env.exposeDevTools}
        challenge={{ id: c.id, slug: c.slug, mode: c.mode, endAt: c.endAt, timeZone: c.timeZone, goalOptions: c.goalOptions, ruleVersion: c.rule?.version ?? 0, lateEntry: c.lateEntry, started: new Date(c.startAt) <= new Date(), open: c.view === 'open', pool: c.pool, campaign: c.campaign ? { sponsor: c.campaign.sponsor, reward: c.campaign.reward } : null }}
        prefs={{ units: prefs.units, locale: prefs.locale }} residence={profile?.residence_country ?? null} invite={invite ?? null}
      />
    </div>
  );
}
