import Link from 'next/link';
import { listArticles } from '@/lib/articles';
export const dynamic = 'force-dynamic';
export const metadata = { title: 'Journal', description: 'Practical writing about weekly running goals. Draft posts are labelled.', alternates: { canonical: '/blog' } };
export default async function Index() {
  const list = await listArticles('blog');
  return (
    <div className="wrap stack" style={{ paddingTop: 32, ['--s' as any]: '20px' }}>
      <h1>Journal</h1><p className="lede">Practical writing about weekly running goals. Draft posts are labelled.</p>
      <div className="grid grid-2">{list.map((a: any) => (
        <Link key={a.slug} href={`/blog/${a.slug}`} className="card flat stack" style={{ textDecoration: 'none', ['--s' as any]: '6px' }}>
          {a.status !== 'published' && <span className="chip warn" style={{ alignSelf: 'flex-start' }}>{a.status === 'demo' ? 'Demo draft' : a.status}</span>}
          <h3>{a.title}</h3><p className="small muted" style={{ margin: 0 }}>{a.summary}</p>
        </Link>))}</div>
    </div>
  );
}
