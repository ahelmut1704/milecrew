import { tx, many } from '@milecrew/server';
export const dynamic = 'force-dynamic';
export default async function Audit() {
  const rows = await tx('service', (db) => many<any>(db, `select a.*, p.display_name from audit_log a left join profiles p on p.user_id=a.actor_id order by a.id desc limit 200`));
  return (
    <>
      <h1 style={{ fontSize: 44 }}>Audit log</h1>
      <p className="small muted">Append-only (database trigger rejects updates and deletes). Actor, role, reason, timestamp and affected record for every privileged change.</p>
      <div className="table-wrap"><table><thead><tr><th>When (UTC)</th><th>Actor</th><th>Action</th><th>Record</th><th>Reason</th></tr></thead><tbody>{rows.map((r: any) => <tr key={r.id}><td className="tiny">{new Date(r.created_at).toISOString().slice(0, 19)}</td><td className="small">{r.display_name ?? 'system'}{r.actor_role ? ` (${r.actor_role})` : ''}</td><td><code className="small">{r.action}</code></td><td className="tiny">{r.entity_type}:{String(r.entity_id).slice(0, 12)}</td><td className="small">{r.reason}</td></tr>)}</tbody></table></div>
    </>
  );
}
