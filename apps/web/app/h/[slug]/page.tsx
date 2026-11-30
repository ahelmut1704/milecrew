import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { tx, one, views } from '@milecrew/server';
import { ChallengeCard } from '@/components/ui';
import { viewerPrefs } from '@/lib/session';
export const dynamic = 'force-dynamic';
async function host(slug: string) { return tx('service', (db) => one<any>(db, 'select * from host_profiles where slug=$1', [slug])); }
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const h = await host((await params).slug);
  return h ? { title: h.name, description: h.bio, alternates: { canonical: `/h/${h.slug}` } } : { robots: { index: false } };
}
export default async function HostPage({ params }: { params: Promise<{ slug: string }> }) {
  const h = await host((await params).slug);
  if (!h) notFound();
  const prefs = await viewerPrefs(null);
  const list = (await tx(null, (db) => views.listPublicChallenges(db))).filter((c) => c.host_slug === h.slug);
  return (
    <div className="wrap stack" style={{ paddingTop: 32, ['--s' as any]: '20px' }}>
      <span className="eyebrow">{({ creator: 'Creator', club: 'Run club', friends: 'Friend group', platform: 'Public schedule' } as any)[h.kind]}{h.city ? ` · ${h.city}` : ''}</span>
      <h1>{h.name}</h1>
      {h.bio && <p className="lede">{h.bio}</p>}
      <h2>Open challenges</h2>
      {list.length ? <div className="grid grid-3">{list.map((c) => <ChallengeCard key={c.id} c={c} unit={prefs.units} locale={prefs.locale} />)}</div> : <p className="muted">No public challenges open right now.</p>}
    </div>
  );
}
