import { formatMoney } from '@milecrew/core';
import { tx, many, ledger } from '@milecrew/server';
import { adjustmentAction, payoutsAction } from '../actions';
import { Msg } from '../Msg';
export const dynamic = 'force-dynamic';
const m = (x: number, c = 'USD') => formatMoney(Number(x), c, 'en-US', { showCode: true });
export default async function Finance({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const [integ, adj, payouts, totals, events] = await tx('service', async (db) => [
    await ledger.integrity(db),
    await many<any>(db, `select sa.*, c.title from settlement_adjustments sa join settlements s on s.id=sa.settlement_id join challenges c on c.id=s.challenge_id order by sa.created_at desc`),
    await many<any>(db, `select p.status, p.currency, count(*)::int n, sum(amount_minor)::bigint amt from payout_jobs p group by 1,2 order by 1`),
    await many<any>(db, `select account, currency, sum(amount_minor)::bigint bal from ledger_entries where account not like 'user:%' and account not like 'pool:%' group by 1,2 order by 1`),
    await many<any>(db, `select event_id, type, signature_valid, received_at, processed_at from payment_events order by received_at desc limit 15`),
  ] as const);
  return (
    <>
      <div className="test-banner" style={{ borderRadius: 8 }}>Sandbox · FakePay · test money only</div>
      <h1 style={{ fontSize: 44 }}>Finance sandbox</h1>
      <Msg searchParams={searchParams} />
      <div className={`notice ${integ.ok ? 'ok' : 'bad'}`}>{integ.ok ? '✓ Ledger balanced: every transaction sums to zero and all accounts net to zero per currency.' : `✕ ${integ.unbalancedTxns} unbalanced transaction(s)`}</div>
      <div className="card flat"><h3>Platform accounts</h3><div className="table-wrap"><table><tbody>{totals.map((t: any) => <tr key={t.account}><td><code>{t.account}</code></td><td className="num">{m(t.bal, t.currency)}</td></tr>)}</tbody></table></div></div>
      <div className="card flat stack"><div className="spread"><h3>Payouts</h3><form action={payoutsAction}><button className="btn small">Process queued payouts</button></form></div>
        <div className="table-wrap"><table><thead><tr><th>Status</th><th className="num">Jobs</th><th className="num">Amount</th></tr></thead><tbody>{payouts.map((p: any) => <tr key={p.status}><td>{p.status}</td><td className="num">{p.n}</td><td className="num">{m(p.amt, p.currency)}</td></tr>)}</tbody></table></div>
        <p className="tiny muted" style={{ margin: 0 }}>pending_identity = no verified payout country yet; blocked_country = withdrawal not enabled in that market. Balances stay owed (payable) until sent.</p></div>
      <div className="card flat stack"><h3>Post-finalization adjustments</h3>{adj.length === 0 ? <p className="small muted">None.</p> : adj.map((a: any) => (
        <div key={a.id} className="inline-form" style={{ borderBottom: '1px solid var(--line)', paddingBottom: 8 }}>
          <span className="small"><b>{a.kind}</b> · {a.title} · {m(a.amount_minor)} · {a.status} — {a.reason}</span>
          {a.status === 'proposed' && <form action={adjustmentAction} className="inline-form"><input type="hidden" name="id" value={a.id} /><input name="reason" required minLength={3} placeholder="Approval note" /><button className="btn small" name="decision" value="approve">Approve</button><button className="btn ghost small" name="decision" value="reject">Reject</button></form>}
        </div>))}
        <p className="tiny muted" style={{ margin: 0 }}>Reviewers propose; finance approves. The proposer can’t approve their own adjustment.</p></div>
      <div className="card flat"><h3>Recent provider webhooks</h3><div className="table-wrap"><table><thead><tr><th>Event</th><th>Type</th><th>Signature</th><th>Processed</th></tr></thead><tbody>{events.map((e: any) => <tr key={e.event_id}><td><code>{e.event_id}</code></td><td>{e.type}</td><td>{e.signature_valid ? '✓ valid' : '✕ invalid'}</td><td>{e.processed_at ? '✓' : '—'}</td></tr>)}</tbody></table></div></div>
    </>
  );
}
