import Link from 'next/link';
import { tx, many } from '@milecrew/server';
import { CreateChallengeForm } from '@/components/ChallengeAdmin';
import { ModeChip } from '@/components/ui';
export const dynamic = 'force-dynamic';
export default async function List() {
  const [rows, hosts] = await tx('service', async (db) => [await many<any>(db, `select c.id, c.title, c.mode, c.status, c.visibility, c.start_at, c.end_at, c.is_test, h.name host, (select count(*)::int from enrollments e where e.challenge_id=c.id) n from challenges c join host_profiles h on h.id=c.host_id order by c.start_at desc`), await many<any>(db, 'select id, name from host_profiles order by name')] as const);
  return (
    <>
      <h1 style={{ fontSize: 44 }}>Challenges</h1>
      <div className="table-wrap"><table><thead><tr><th>Title</th><th>Mode</th><th>Status</th><th>Window (UTC)</th><th className="num">Entries</th></tr></thead><tbody>
        {rows.map((c: any) => <tr key={c.id}><td><Link href={`/ops/challenges/${c.id}`}>{c.title}</Link><div className="tiny muted">{c.host}{c.visibility === 'private' ? ' · private' : ''}{c.is_test ? ' · TEST' : ''}</div></td><td><ModeChip mode={c.mode} /></td><td>{c.status}</td><td className="small">{new Date(c.start_at).toISOString().slice(0, 16)} → {new Date(c.end_at).toISOString().slice(0, 16)}</td><td className="num">{c.n}</td></tr>)}
      </tbody></table></div>
      <CreateChallengeForm hosts={hosts} back="/ops/challenges" />
    </>
  );
}
