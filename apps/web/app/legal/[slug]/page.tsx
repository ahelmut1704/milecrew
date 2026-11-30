import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getArticle } from '@/lib/articles';
import { Markdown } from '@/lib/md';
export const dynamic = 'force-dynamic';
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const a = await getArticle('legal', (await params).slug);
  if (!a) return { robots: { index: false } };
  const indexable = a.status === 'published' && a.indexable;
  return { title: a.title, description: a.summary, alternates: { canonical: `/legal/${a.slug}` }, robots: indexable ? undefined : { index: false, follow: true } };
}
export default async function Article({ params }: { params: Promise<{ slug: string }> }) {
  const a = await getArticle('legal', (await params).slug);
  if (!a) notFound();
  return (
    <article className="wrap stack" style={{ paddingTop: 32, ['--s' as any]: '16px' }}>
      {a.status !== 'published' && <div className="notice warn"><b>{a.status === 'review' ? 'Pending legal review' : 'Draft / demo content'}</b> — not published, not indexed, and not a factual claim.</div>}
      <h1 style={{ fontSize: 'clamp(32px,6vw,56px)' }}>{a.title}</h1>
      <p className="small muted">Updated {new Date(a.updated_at).toISOString().slice(0, 10)}{a.verified_on ? ` · facts verified ${new Date(a.verified_on).toISOString().slice(0, 10)}` : ''}</p>
      <Markdown source={a.body_md} />
    </article>
  );
}
