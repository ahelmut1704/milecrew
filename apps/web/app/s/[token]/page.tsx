import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { formatDistance, formatGoal } from '@milecrew/core';
import { verifyShareToken, shareData } from '@/lib/share';

export const dynamic = 'force-dynamic';
async function get(token: string) { const id = verifyShareToken(token); return id ? shareData(id) : null; }
export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const d = await get(token);
  if (!d) return { robots: { index: false } };
  return { title: `${formatDistance(d.approved_m, d.units, d.locale)} this week`, robots: { index: false }, openGraph: { images: [`/api/share/${token}?format=wide`] } };
}
/** Public result page reached from a shared card. Aggregate only. */
export default async function SharedResult({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const d = await get(token);
  if (!d) notFound();
  return (
    <div className="wrap stack" style={{ paddingTop: 40, maxWidth: 640 }}>
      <span className="eyebrow">{d.visibility === 'private' ? 'Private crew challenge' : d.title}</span>
      <div className="big-stat">{formatDistance(d.approved_m, d.units, d.locale, { withUnit: false })}<small>{d.units}</small></div>
      <p className="lede">{d.approved_m >= d.goal_m ? `Goal cleared: ${formatGoal(d.goal_m, d.units, d.locale)}.` : `Goal: ${formatGoal(d.goal_m, d.units, d.locale)}.`} {d.crew_done} of {d.crew_total} in the crew finished.</p>
      {d.visibility === 'public' ? <Link className="btn tape" href={`/c/${d.slug}`}>Run with this crew</Link> : <Link className="btn tape" href="/challenges">Find a challenge</Link>}
    </div>
  );
}
