import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getActor } from '@/lib/session';
export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false }, title: 'Operations' };
const NAV: [string, string, string[]][] = [
  ['/ops', 'Dashboard', ['admin', 'reviewer', 'support', 'finance']], ['/ops/review', 'Review & appeals', ['admin', 'reviewer']], ['/ops/challenges', 'Challenges', ['admin']],
  ['/ops/finance', 'Finance sandbox', ['admin', 'finance']], ['/ops/rewards', 'Rewards & causes', ['admin', 'finance']], ['/ops/markets', 'Markets', ['admin']],
  ['/ops/creators', 'Creators', ['admin']], ['/ops/support', 'Support & moderation', ['admin', 'support']], ['/ops/jobs', 'Jobs', ['admin']], ['/ops/outbox', 'Outbox', ['admin']], ['/ops/audit', 'Audit log', ['admin']],
];
export default async function OpsLayout({ children }: { children: React.ReactNode }) {
  const a = await getActor();
  if (!a) redirect('/signin?next=/ops');
  if (!a.roles.some((r) => r !== 'host')) redirect('/');
  return (
    <div className="wrap ops-shell">
      <nav className="ops-nav" aria-label="Operations">{NAV.filter(([, , r]) => r.some((x) => a.roles.includes(x as any))).map(([h, l]) => <Link key={h} href={h}>{l}</Link>)}</nav>
      <div className="stack" style={{ minWidth: 0 }}>{children}</div>
    </div>
  );
}
