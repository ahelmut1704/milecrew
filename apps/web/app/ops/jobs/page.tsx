import { tx, many } from '@milecrew/server';
import { runJobsAction } from '../actions';
import { Msg } from '../Msg';
export const dynamic = 'force-dynamic';
export default async function Jobs({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const runs = await tx('service', (db) => many<any>(db, 'select * from job_runs order by started_at desc limit 60'));
  return (
    <>
      <div className="spread"><h1 style={{ fontSize: 44 }}>Jobs</h1><form action={runJobsAction}><button className="btn small">Run a scheduler tick now</button></form></div>
      <Msg searchParams={searchParams} />
      <p className="small muted">Production runs <code>pnpm jobs --loop</code> (every minute). Every step is idempotent and recorded here.</p>
      <div className="table-wrap"><table><thead><tr><th>Job</th><th>Status</th><th>Started</th><th>Detail / error</th></tr></thead><tbody>{runs.map((r: any) => <tr key={r.id}><td>{r.job}</td><td>{r.status === 'failed' ? '✕ failed' : r.status === 'ok' ? '✓ ok' : '… running'}</td><td className="small">{new Date(r.started_at).toISOString().slice(0, 19)}</td><td className="tiny"><code>{(r.error ?? JSON.stringify(r.detail)).slice(0, 200)}</code></td></tr>)}</tbody></table></div>
    </>
  );
}
