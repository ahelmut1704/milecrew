import Link from 'next/link';
import { listArticles } from '@/lib/articles';
import { SupportForm } from '@/components/SupportForm';
export const dynamic = 'force-dynamic';
export const metadata = { title: 'Help', description: 'How challenges, runs, reviews and privacy work.', alternates: { canonical: '/help' } };
export default async function Index() {
  const list = await listArticles('help');
  return (
    <div className="wrap stack" style={{ paddingTop: 32, ['--s' as any]: '20px' }}>
      <h1>Help</h1><p className="lede">How challenges, runs, reviews and privacy work.</p>
      <div className="grid grid-2">{list.map((a: any) => (
        <Link key={a.slug} href={`/help/${a.slug}`} className="card flat stack" style={{ textDecoration: 'none', ['--s' as any]: '6px' }}>
          {a.status !== 'published' && <span className="chip warn" style={{ alignSelf: 'flex-start' }}>{a.status === 'demo' ? 'Demo draft' : a.status}</span>}
          <h3>{a.title}</h3><p className="small muted" style={{ margin: 0 }}>{a.summary}</p>
        </Link>))}</div>
      <SupportForm />
    </div>
  );
}
