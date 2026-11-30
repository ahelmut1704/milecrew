import { tx, views } from '@milecrew/server';
import { ChallengeCard } from '@/components/ui';
import { viewerPrefs } from '@/lib/session';
export const dynamic = 'force-dynamic';
export const metadata = { title: 'Challenges', description: 'Open weekly running challenges you can join from anywhere.', alternates: { canonical: '/challenges' } };

export default async function Challenges() {
  const prefs = await viewerPrefs(null);
  const list = await tx(null, (db) => views.listPublicChallenges(db, { includeTest: true }));
  const real = list.filter((c) => !c.is_test);
  const test = list.filter((c) => c.is_test);
  return (
    <div className="wrap stack" style={{ paddingTop: 32, ['--s' as any]: '24px' }}>
      <div className="stack" style={{ ['--s' as any]: '8px' }}><span className="eyebrow">This week and next</span><h1>Challenges</h1><p className="lede">Free crew challenges are open to everyone where we operate. Reward and paid modes show their availability before you join.</p></div>
      {real.length === 0 && <div className="notice">No open challenges right now. Check back soon.</div>}
      <div className="grid grid-3">{real.map((c) => <ChallengeCard key={c.id} c={c} unit={prefs.units} locale={prefs.locale} />)}</div>
      {test.length > 0 && <><h2>Sandbox</h2><p className="muted">Test-money challenges for evaluating the paid flow. No real money moves.</p><div className="grid grid-3">{test.map((c) => <ChallengeCard key={c.id} c={c} unit={prefs.units} locale={prefs.locale} />)}</div></>}
    </div>
  );
}
