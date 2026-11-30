import { formatMoney } from '@milecrew/core';
import { tx, many } from '@milecrew/server';
import { fulfillmentAction, causeAction, approveCampaignAction } from '../actions';
import { Msg } from '../Msg';
export const dynamic = 'force-dynamic';
export default async function Rewards({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const [camps, fulfil, cause] = await tx('service', async (db) => [
    await many<any>(db, `select c.*, ch.title, s.name sponsor, b.name beneficiary, (select count(*)::int from reward_entitlements re where re.campaign_id=c.id and re.status<>'void') ents from campaigns c join challenges ch on ch.id=c.challenge_id join organizations s on s.id=c.sponsor_id left join organizations b on b.id=c.beneficiary_id`),
    await many<any>(db, `select f.id, f.status, f.code, f.issued_at, f.failure_reason, ch.title from fulfillments f join reward_entitlements re on re.id=f.entitlement_id join campaigns c on c.id=re.campaign_id join challenges ch on ch.id=c.challenge_id order by f.issued_at desc nulls last`),
    await many<any>(db, `select cl.*, ch.title from cause_ledger cl join campaigns c on c.id=cl.campaign_id join challenges ch on ch.id=c.challenge_id order by cl.created_at desc`),
  ] as const);
  return (
    <>
      <h1 style={{ fontSize: 44 }}>Rewards & causes</h1>
      <Msg searchParams={searchParams} />
      {camps.map((c: any) => (
        <div key={c.id} className="card flat stack" style={{ ['--s' as any]: '8px' }}>
          <div className="spread"><b>{c.title}</b><span className="chip">{c.kind} · {c.status}</span></div>
          <div className="small">{c.sponsor}{c.beneficiary ? ` → ${c.beneficiary}` : ''} · {c.reward_description} · allocation {c.allocation}{c.quantity ? ` · ${c.ents}/${c.quantity} allocated` : ''}{c.cap_minor ? ` · ${formatMoney(c.rate_minor, c.currency, 'en-US')} per finisher, cap ${formatMoney(c.cap_minor, c.currency, 'en-US')}` : ''}{c.is_test ? ' · TEST' : ''}</div>
          {c.status === 'draft' && <form action={approveCampaignAction} className="inline-form"><input type="hidden" name="id" value={c.id} /><input name="reason" required placeholder="Approval reference" /><button className="btn small">Approve campaign</button></form>}
          {c.kind === 'cause' && <form action={causeAction} className="inline-form"><input type="hidden" name="id" value={c.id} /><select name="kind"><option value="sent">Funds sent</option><option value="beneficiary_confirmed">Beneficiary confirmed</option></select><input name="amount" placeholder="Amount" required /><input name="note" placeholder="Note" required /><input name="receipt" placeholder="Redacted receipt URL (optional)" /><button className="btn small">Record</button></form>}
        </div>
      ))}
      <div className="card flat"><h3>Fulfillments</h3><div className="table-wrap"><table><thead><tr><th>Challenge</th><th>Status</th><th>Code</th><th></th></tr></thead><tbody>{fulfil.map((f: any) => <tr key={f.id}><td>{f.title}</td><td>{f.status}{f.failure_reason ? ` (${f.failure_reason})` : ''}</td><td><code>{f.code}</code></td><td>{['issued', 'failed'].includes(f.status) && <form action={fulfillmentAction} className="inline-form"><input type="hidden" name="id" value={f.id} /><input name="reason" placeholder="Reason" required /><select name="status">{f.status === 'issued' ? <><option value="expired">expired</option><option value="failed">failed</option></> : <option value="issued">re-issue</option>}</select><button className="btn small">Set</button></form>}</td></tr>)}</tbody></table></div></div>
      <div className="card flat"><h3>Cause ledger</h3><p className="tiny muted">Projected impact is computed live on the challenge page; obligations are recorded at finalization; sent and confirmed are recorded by finance.</p><div className="table-wrap"><table><tbody>{cause.map((x: any) => <tr key={x.id}><td>{x.title}</td><td>{x.kind}</td><td className="num">{formatMoney(Number(x.amount_minor), x.currency, 'en-US', { showCode: true })}</td><td className="small">{x.note}</td></tr>)}</tbody></table></div></div>
    </>
  );
}
