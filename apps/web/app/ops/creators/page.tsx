import { tx, reports } from '@milecrew/server';
export const dynamic = 'force-dynamic';
export default async function Creators({ searchParams }: { searchParams: Promise<{ internal?: string }> }) {
  const inc = (await searchParams).internal === '1';
  const rows = await tx('service', (db) => reports.creatorFunnel(db, { includeInternal: inc }));
  return (
    <>
      <h1 style={{ fontSize: 44 }}>Creators & campaigns</h1>
      <p className="small muted">Unique people per step, deduplicated, first-party attribution within a 30-day scope. Sorted by returning runners (joined a distinct next challenge). {inc ? 'Including demo data.' : <a href="?internal=1">Include demo data</a>}</p>
      <div className="table-wrap"><table><thead><tr><th>Link</th><th>Channel</th><th className="num">Landings</th><th className="num">Signups</th><th className="num">Joined</th><th className="num">Activated</th><th className="num">Finished</th><th className="num">Shared</th><th className="num">Returning</th></tr></thead><tbody>
        {rows.map((r: any) => <tr key={r.code}><td><code>/r/{r.code}</code><div className="tiny muted">{r.host} · {r.label}</div></td><td>{r.channel}</td><td className="num">{r.landings}</td><td className="num">{r.signups}</td><td className="num">{r.joiners}</td><td className="num">{r.activated}</td><td className="num">{r.finished}</td><td className="num">{r.sharers}</td><td className="num"><b>{r.returning_runners}</b></td></tr>)}
      </tbody></table></div>
    </>
  );
}
