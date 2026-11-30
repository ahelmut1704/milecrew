import { tx, many } from '@milecrew/server';
import { supportAction, moderateAction } from '../actions';
import { Msg } from '../Msg';
export const dynamic = 'force-dynamic';
export default async function Support({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const [cases, profiles] = await tx('service', async (db) => [await many<any>(db, `select s.*, p.display_name from support_cases s left join profiles p on p.user_id=s.user_id order by s.status='resolved', s.created_at desc limit 50`), await many<any>(db, `select user_id, display_name, moderation_status from profiles where user_id in (select user_id from enrollments) order by display_name limit 100`)] as const);
  return (
    <>
      <h1 style={{ fontSize: 44 }}>Support & moderation</h1>
      <Msg searchParams={searchParams} />
      {cases.map((c: any) => (
        <div key={c.id} className="card flat stack" style={{ ['--s' as any]: '6px' }}>
          <div className="spread"><b>{c.subject}</b><span className="chip">{c.status}</span></div>
          <p className="small" style={{ margin: 0 }}>{c.display_name ?? 'Anonymous'}: {c.body}</p>
          {c.status !== 'resolved' ? <form action={supportAction} className="inline-form"><input type="hidden" name="id" value={c.id} /><input name="resolution" required minLength={3} placeholder="Resolution" /><button className="btn small">Resolve</button></form> : <p className="tiny muted" style={{ margin: 0 }}>Resolved: {c.resolution}</p>}
        </div>
      ))}
      <div className="card flat"><h3>Profiles</h3><div className="table-wrap"><table><tbody>{profiles.map((p: any) => <tr key={p.user_id}><td>{p.display_name}</td><td>{p.moderation_status}</td><td><form action={moderateAction} className="inline-form"><input type="hidden" name="userId" value={p.user_id} /><select name="status" defaultValue={p.moderation_status}><option value="ok">ok</option><option value="hidden">hide name</option><option value="suspended">suspend</option></select><input name="reason" required minLength={3} placeholder="Reason" /><button className="btn small">Apply</button></form></td></tr>)}</tbody></table></div></div>
    </>
  );
}
