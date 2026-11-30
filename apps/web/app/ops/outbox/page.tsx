import { tx, many, env } from '@milecrew/server';
export const dynamic = 'force-dynamic';
/** Local email outbox (MAIL_TRANSPORT=outbox). Recipients are masked; auth codes are shown only in dev. */
export default async function Outbox() {
  const rows = await tx('service', (db) => many<any>(db, `select d.template, d.kind, d.status, d.attempts, d.subject, d.body, d.link, d.created_at, d.scheduled_for, d.last_error, coalesce(d.to_address, u.email) addr from message_deliveries d left join users u on u.id=d.user_id order by d.created_at desc limit 100`));
  return (
    <>
      <h1 style={{ fontSize: 44 }}>Outbox</h1>
      <p className="small muted">No real email is sent locally. Transactional, reminder and marketing kinds are kept distinct; reminders respect preferences and quiet hours; dedupe keys prevent double sends.</p>
      <div className="table-wrap"><table><thead><tr><th>When</th><th>To</th><th>Kind</th><th>Status</th><th>Message</th></tr></thead><tbody>{rows.map((r: any, i: number) => <tr key={i}><td className="tiny">{new Date(r.scheduled_for).toISOString().slice(0, 16)}</td><td className="small">{String(r.addr ?? '—').replace(/^(.).*@/, '$1***@')}</td><td>{r.kind}</td><td>{r.status}{r.attempts > 1 ? ` (${r.attempts} tries)` : ''}{r.last_error ? <div className="tiny muted">{r.last_error}</div> : null}</td><td className="small"><b>{r.subject}</b><div className="muted">{r.kind === 'auth' && !env.exposeDevTools ? '[hidden]' : r.body}</div>{r.link && <code className="tiny">{r.link}</code>}</td></tr>)}</tbody></table></div>
    </>
  );
}
