import Link from 'next/link';
import { redirect } from 'next/navigation';
import { tx, challenges, views } from '@milecrew/server';
import { ChallengeCard } from '@/components/ui';
import { viewerPrefs } from '@/lib/session';

export const metadata = { robots: { index: false, follow: false }, title: 'Invite' };
const REASONS: Record<string, string> = {
  unknown: 'We couldn’t find this invite. Check the link with whoever sent it.',
  revoked: 'This invite was turned off by the host.',
  expired: 'This invite has expired.',
  used_up: 'This invite has been used the maximum number of times.',
  challenge_closed: 'Entry to this challenge has closed.',
  challenge_cancelled: 'This challenge was cancelled.',
};

/** Invite landing: valid → challenge page with the invite attached; otherwise explain and offer an open challenge. */
export default async function InvitePage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const chk = await tx('service', (db) => challenges.checkInvite(db, code));
  if (chk.ok) redirect(`/c/${chk.invite.slug}?invite=${encodeURIComponent(code)}`);
  const prefs = await viewerPrefs(null);
  const open = await tx('service', (db) => views.listPublicChallenges(db));
  const alt = open.find((c) => chk.challenge?.series_key && c.slug !== chk.challenge.slug && c.title === chk.challenge.title) ?? open[0];
  return (
    <div className="wrap stack" style={{ paddingTop: 40, maxWidth: 640 }}>
      <span className="eyebrow">Invite</span>
      <h1>This link can’t be used</h1>
      <p className="lede">{REASONS[chk.reason]}</p>
      {alt && <><h2 style={{ marginTop: 32 }}>Open this week</h2><ChallengeCard c={alt} unit={prefs.units} locale={prefs.locale} /></>}
      <p><Link href="/challenges">See all open challenges →</Link></p>
    </div>
  );
}
