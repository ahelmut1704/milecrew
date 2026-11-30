import { CAPABILITIES } from '@milecrew/core';
import { tx, markets, many } from '@milecrew/server';
import { marketAction } from '../actions';
import { Msg } from '../Msg';
export const dynamic = 'force-dynamic';
export default async function Markets({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const [list, hist] = await tx('service', async (db) => [await markets.listPolicies(db), await many<any>(db, 'select market_code, version, reason, effective_at from market_policies order by effective_at desc limit 20')] as const);
  return (
    <>
      <h1 style={{ fontSize: 44 }}>Market capabilities</h1>
      <Msg searchParams={searchParams} />
      <p className="small muted">One policy service drives discovery, enrollment, checkout, rewards and payouts. Financial capabilities default to off without an approved configuration. Every change creates a new version and an audit record; existing entries keep their obligations (settled or refunded in full).</p>
      <div className="table-wrap"><table><thead><tr><th>Market</th><th>v</th>{CAPABILITIES.map((c) => <th key={c}>{c.replace(/_/g, ' ')}</th>)}</tr></thead><tbody>
        {list.map((p: any) => <tr key={p.market_code}><td><b>{p.market_code}</b></td><td>{p.version}</td>{CAPABILITIES.map((c) => <td key={c}>{p.capabilities[c]?.enabled ? `✓ ${p.capabilities[c]?.environment ?? ''}` : (c === 'free_participation' && !p.capabilities[c]) ? '✓' : '✕ off'}</td>)}</tr>)}
      </tbody></table></div>
      {list.map((p: any) => (
        <details key={p.market_code} className="card flat"><summary>Edit {p.market_code}</summary>
          <form action={marketAction} className="stack" style={{ ['--s' as any]: '8px' }}>
            <input type="hidden" name="market" value={p.market_code} />
            <div className="row">{CAPABILITIES.map((c) => <label key={c} className="check small"><input type="checkbox" name={`cap_${c}`} defaultChecked={!!p.capabilities[c]?.enabled || (c === 'free_participation' && !p.capabilities[c])} />{c}</label>)}</div>
            <input name="reason" required minLength={3} placeholder="Reason / approval reference" />
            <button className="btn small">Publish new version (sandbox)</button>
          </form>
        </details>
      ))}
      <div className="card flat"><h3>History</h3><ul className="small">{hist.map((h: any) => <li key={h.market_code + h.version}>{h.market_code} v{h.version} — {h.reason} ({new Date(h.effective_at).toISOString().slice(0, 10)})</li>)}</ul></div>
    </>
  );
}
