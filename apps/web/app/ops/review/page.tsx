import { tx, activities } from '@milecrew/server';
import { decideActivityAction, resolveAppealAction } from '../actions';
import { Msg } from '../Msg';
export const dynamic = 'force-dynamic';

/** Review queue: explainable signals, no maps. Reviewers see time/distance/pace and flags — not routes — by default. */
export default async function Review({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const q = await tx('service', (db) => activities.reviewQueue(db));
  return (
    <>
      <h1 style={{ fontSize: 44 }}>Review & appeals</h1>
      <Msg searchParams={searchParams} />
      {q.length === 0 && <p className="muted">Nothing waiting.</p>}
      {q.map((a: any) => (
        <div key={a.id} className="card flat stack" style={{ ['--s' as any]: '10px' }}>
          <div className="spread"><b>{a.display_name}</b><span className="chip">{a.source}</span></div>
          <div className="small">{new Date(a.started_at).toISOString().slice(0, 16)}Z · {(a.reported_distance_m / 1000).toFixed(2)} km · moving {Math.round(a.moving_s / 60)} min / elapsed {Math.round(a.elapsed_s / 60)} min · pace {a.moving_s && a.reported_distance_m ? `${Math.floor(a.moving_s / (a.reported_distance_m / 1000) / 60)}:${String(Math.round((a.moving_s / (a.reported_distance_m / 1000)) % 60)).padStart(2, '0')}/km` : '—'}{a.recorded_offline ? ' · synced late' : ''}{a.evidence_count ? ` · ${a.evidence_count} evidence file(s)` : ''}</div>
          {a.anomaly_flags.length > 0 && <ul className="small" style={{ margin: 0 }}>{a.anomaly_flags.map((f: any, i: number) => <li key={i}><b>{f.code}</b>: {f.detail}</li>)}</ul>}
          {a.appeal_id ? (
            <form action={resolveAppealAction} className="inline-form">
              <input type="hidden" name="id" value={a.appeal_id} />
              <span className="small">Appeal (run is {a.status}{a.status_reason ? `: ${a.status_reason}` : ''}): “{a.appeal_message}”</span>
              <input name="note" placeholder="Resolution note (sent to audit log)" required minLength={3} />
              <button className="btn small" name="outcome" value="upheld">Uphold → count run</button>
              <button className="btn ghost small" name="outcome" value="denied">Deny</button>
            </form>
          ) : (
            <form action={decideActivityAction} className="inline-form">
              <input type="hidden" name="id" value={a.id} />
              <select name="reason" defaultValue="gps_unreliable" aria-label="Reason">
                <option value="looks_genuine">Looks genuine</option><option value="gps_glitch_ok">GPS glitch, otherwise fine</option>
                <option value="vehicle_speed">Vehicle speed</option><option value="gps_unreliable">GPS unreliable</option><option value="not_a_run">Not a run</option><option value="duplicate">Duplicate</option><option value="other">Other</option>
              </select>
              <input name="note" placeholder="Note (optional)" />
              <button className="btn small" name="decision" value="accept">Accept</button>
              <button className="btn ghost small" name="decision" value="reject">Reject</button>
            </form>
          )}
        </div>
      ))}
    </>
  );
}
