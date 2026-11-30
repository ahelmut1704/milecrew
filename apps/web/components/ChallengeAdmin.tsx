import Link from 'next/link';
import { formatInstant, formatMoney, settlePool, PRESETS } from '@milecrew/core';
import { tx, one, many, reports, ledger, type Actor } from '@milecrew/server';
import { publishAction, cancelAction, finalizeAction, cloneAction, inviteAction, revokeInviteAction, createChallengeAction } from '@/app/ops/actions';
import { ModeChip } from './ui';

/** Detail/management view shared by ops (/ops/challenges) and hosts (/host/challenges). Aggregates only for hosts. */
export async function ChallengeAdmin({ id, actor, back }: { id: string; actor: Actor; back: string }) {
  const isOps = actor.roles.includes('admin');
  const data = await tx('service', async (db) => {
    const c = await one<any>(db, `select c.*, h.name host_name, h.can_publish from challenges c join host_profiles h on h.id=c.host_id where c.id=$1`, [id]);
    if (!c || (!isOps && !actor.hostIds.includes(c.host_id))) return null;
    return {
      c,
      goals: await many<any>(db, 'select distance_m from challenge_goal_options where challenge_id=$1 order by sort', [id]),
      rules: await many<any>(db, 'select version, published_at from rule_versions where challenge_id=$1 order by version', [id]),
      invites: await many<any>(db, 'select code, uses, max_uses, expires_at, revoked_at from invites where challenge_id=$1 order by created_at desc', [id]),
      report: await reports.hostReport(db, id),
      pool: await one<any>(db, 'select * from paid_pools where challenge_id=$1', [id]),
      settlement: await one<any>(db, 'select * from settlements where challenge_id=$1', [id]),
      entries: isOps ? await many<any>(db, `select e.id, e.status, e.goal_m, e.goal_reached_at, pi.status pay, coalesce((select sum(credited_m) from challenge_credits cc where cc.enrollment_id=e.id and cc.status='approved'),0)::int approved, coalesce((select sum(credited_m) from challenge_credits cc where cc.enrollment_id=e.id and cc.status='provisional'),0)::int pending from enrollments e left join payment_intents pi on pi.enrollment_id=e.id where e.challenge_id=$1 order by e.id`, [id]) : [],
      balances: isOps ? await ledger.balances(db, { challengeId: id }) : [],
      adjustments: isOps ? await many<any>(db, `select sa.* from settlement_adjustments sa join settlements s on s.id=sa.settlement_id where s.challenge_id=$1`, [id]) : [],
    };
  });
  if (!data) return <div className="notice bad">Not found or not yours.</div>;
  const { c, goals, rules, invites, report, pool, settlement, entries, balances, adjustments } = data;
  const tr = c.time_resolution ?? {};
  const fmt = (x: number) => formatMoney(x, pool?.currency ?? 'USD', 'en-US', { showCode: true });
  // Preview from current approved credits (no writes). Only captured entries are in the pool.
  const preview = pool && !settlement ? settlePool({ currency: pool.currency, entryMinor: pool.entry_minor, feeBps: pool.fee_bps },
    entries.filter((e: any) => e.pay === 'captured').map((e: any) => ({ enrollmentId: e.id, userId: e.id, outcome: e.approved >= e.goal_m ? 'finished' : 'missed', completedAt: e.goal_reached_at ? new Date(e.goal_reached_at).getTime() : null })), { cancelled: c.status === 'cancelled' }) : null;
  const shown = settlement?.result ?? preview;
  return (
    <div className="stack" style={{ ['--s' as any]: '20px' }}>
      {c.is_test && <div className="test-banner" style={{ borderRadius: 8 }}>Test data · sandbox money</div>}
      <div className="row"><span className="eyebrow">{c.host_name}</span><ModeChip mode={c.mode} /><span className="chip solid">{c.status}</span>{c.visibility === 'private' && <span className="chip">private</span>}</div>
      <h1 style={{ fontSize: 40 }}>{c.title}</h1>
      <div className="card flat">
        <dl className="kv small">
          <dt>Host time zone</dt><dd>{c.host_time_zone}</dd>
          <dt>Start (wall → UTC)</dt><dd>{c.start_local} → {new Date(c.start_at).toISOString()} · {formatInstant(c.start_at, c.host_time_zone, 'en-GB', { withZone: true })}</dd>
          <dt>End (wall → UTC)</dt><dd>{c.end_local} → {new Date(c.end_at).toISOString()} · {formatInstant(c.end_at, c.host_time_zone, 'en-GB', { withZone: true })}</dd>
          <dt>Goals</dt><dd>{goals.map((g: any) => `${g.distance_m / 1000} km`).join(', ')}</dd>
          <dt>Sources</dt><dd>{c.accepted_sources.join(', ')} · grace {c.grace_minutes / 60} h · late entry {c.late_entry ? 'yes' : 'no'}</dd>
          <dt>Rules</dt><dd>{rules.length ? rules.map((r: any) => `v${r.version}`).join(', ') : 'not yet published'}</dd>
          <dt>Public page</dt><dd><Link href={`/c/${c.slug}`}>/c/{c.slug}</Link></dd>
        </dl>
      </div>
      {(tr.start || tr.end) && <div className="notice warn"><b>Daylight-saving check before publishing.</b>{[['Start', tr.start], ['End', tr.end]].filter(([, x]) => x).map(([k, x]: any) => <div key={k}>{k}: {x.note} Resolved to {x.resolvedWall ?? ''} ({x.instant}).</div>)}</div>}

      <div className="card flat stack">
        <h3>Aggregate report</h3>
        <dl className="kv small"><dt>Joined</dt><dd>{report.joined}</dd><dt>First runs</dt><dd>{report.firstRuns}</dd><dt>Completed</dt><dd>{report.completed}</dd><dt>Reward claims</dt><dd>{report.claims}</dd></dl>
        <p className="tiny muted" style={{ margin: 0 }}>{report.note} Hosts and sponsors never see routes, payment details or health data.</p>
      </div>

      <div className="card flat stack">
        <h3>Actions</h3>
        {c.status === 'draft' && (isOps || c.can_publish ? (
          <form action={publishAction} className="inline-form"><input type="hidden" name="id" value={c.id} /><input type="hidden" name="back" value={back} /><input name="reason" placeholder="Publish note" defaultValue="Reviewed times, goals and rules" /><button className="btn small tape">Publish</button></form>
        ) : <p className="small">Draft submitted. An operator reviews and publishes it (your host profile doesn’t have publishing rights).</p>)}
        <form action={cloneAction} className="inline-form"><input type="hidden" name="id" value={c.id} /><input type="hidden" name="back" value={back} /><button className="btn ghost small">Schedule next week (same local times)</button></form>
        {isOps && ['review', 'active'].includes(c.status) && <form action={finalizeAction} className="inline-form"><input type="hidden" name="id" value={c.id} /><label className="check small"><input type="checkbox" name="force" /> Force (skip grace/review wait)</label><button className="btn small">Finalize{c.mode === 'paid' ? ' & settle' : ''}</button></form>}
        {isOps && c.status === 'finalized' && <form action={finalizeAction} className="inline-form"><input type="hidden" name="id" value={c.id} /><button className="btn ghost small">Run finalize again (idempotent)</button></form>}
        {isOps && !['finalized', 'cancelled'].includes(c.status) && <form action={cancelAction} className="inline-form"><input type="hidden" name="id" value={c.id} /><input name="reason" placeholder="Reason shown to runners" required minLength={3} /><button className="btn ghost small">Cancel challenge</button></form>}
      </div>

      <div className="card flat stack">
        <h3>Invite links</h3>
        <form action={inviteAction} className="inline-form"><input type="hidden" name="id" value={c.id} /><input type="hidden" name="back" value={back} /><input name="maxUses" type="number" min={1} placeholder="Max uses (optional)" /><button className="btn small">Create invite</button></form>
        {invites.length > 0 && <div className="table-wrap"><table><thead><tr><th>Link</th><th className="num">Uses</th><th>Expires</th><th></th></tr></thead><tbody>{invites.map((i: any) => <tr key={i.code}><td><code>/i/{i.code}</code></td><td className="num">{i.uses}{i.max_uses ? `/${i.max_uses}` : ''}</td><td>{i.revoked_at ? 'revoked' : i.expires_at ? new Date(i.expires_at).toISOString().slice(0, 10) : '—'}</td><td>{!i.revoked_at && <form action={revokeInviteAction}><input type="hidden" name="code" value={i.code} /><input type="hidden" name="id" value={c.id} /><input type="hidden" name="back" value={back} /><button className="linkish small">Revoke</button></form>}</td></tr>)}</tbody></table></div>}
      </div>

      {isOps && shown && (
        <div className="card stack">
          <div className="spread"><h3>{settlement ? 'Settlement (final)' : 'Settlement preview (not posted)'}</h3>{c.is_test && <span className="chip test">Test money</span>}</div>
          <dl className="kv small">
            <dt>Scenario</dt><dd>{shown.scenario}</dd><dt>Entries × entry</dt><dd>{shown.entries} × {fmt(shown.entryMinor)} = {fmt(shown.collectedMinor)}</dd>
            <dt>Finishers</dt><dd>{shown.finishers}</dd><dt>Forfeits</dt><dd>{fmt(shown.forfeitMinor)}</dd><dt>Fee ({shown.feeBps / 100}% of forfeits)</dt><dd>{fmt(shown.feeMinor)}</dd>
            <dt>Bonus pool</dt><dd>{fmt(shown.bonusPoolMinor)} → {fmt(shown.perFinisherBonusMinor)} each{shown.remainderMinor ? ` (+1¢ to first ${shown.remainderMinor} finishers)` : ''}</dd>
            <dt>Per finisher total</dt><dd><b>{fmt(shown.entryMinor + shown.perFinisherBonusMinor)}</b></dd>
            <dt>Reconciles</dt><dd>{fmt(shown.paidOutMinor)} paid + {fmt(shown.feeMinor)} fee = {fmt(shown.paidOutMinor + shown.feeMinor)} {shown.paidOutMinor + shown.feeMinor === shown.collectedMinor ? '✓ equals collected' : '✕ MISMATCH'}</dd>
          </dl>
          {balances.length > 0 && <><h3>Ledger accounts for this challenge</h3><div className="table-wrap"><table><thead><tr><th>Account</th><th className="num">Entries</th><th className="num">Balance</th></tr></thead><tbody>{balances.map((b: any) => <tr key={b.account + b.currency}><td><code>{b.account.replace(/user:([0-9a-f]{8})[0-9a-f-]+/, 'user:$1…')}</code></td><td className="num">{b.entries}</td><td className="num">{fmt(Number(b.balance))}</td></tr>)}</tbody></table></div><p className="tiny muted">Signed: debit +, credit −. A settled pool account balances to 0.</p></>}
          {adjustments.length > 0 && <p className="small">{adjustments.length} post-finalization adjustment(s) — see <Link href="/ops/finance">Finance</Link>.</p>}
        </div>
      )}
      {isOps && entries.length > 0 && <details className="card flat"><summary>Entries ({entries.length}) — ids only</summary><div className="table-wrap"><table><thead><tr><th>Enrollment</th><th>Status</th><th>Payment</th><th className="num">Approved km</th><th className="num">Pending km</th><th className="num">Goal km</th></tr></thead><tbody>{entries.map((e: any) => <tr key={e.id}><td><code>{e.id.slice(0, 8)}</code></td><td>{e.status}</td><td>{e.pay ?? '—'}</td><td className="num">{(e.approved / 1000).toFixed(2)}</td><td className="num">{(e.pending / 1000).toFixed(2)}</td><td className="num">{e.goal_m / 1000}</td></tr>)}</tbody></table></div></details>}
    </div>
  );
}

export function CreateChallengeForm({ hosts, back }: { hosts: { id: string; name: string }[]; back: string }) {
  const today = new Date();
  const next = (d: number) => new Date(today.getTime() + d * 86400000).toISOString().slice(0, 10);
  return (
    <form action={createChallengeAction} className="card flat stack" style={{ ['--s' as any]: '12px' }}>
      <h3>New challenge from a preset</h3>
      <input type="hidden" name="back" value={back} />
      <div className="grid grid-2">
        <div><label htmlFor="t">Title</label><input id="t" name="title" required defaultValue={PRESETS[0].title} /></div>
        <div><label htmlFor="h">Host</label><select id="h" name="hostId">{hosts.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select></div>
      </div>
      <div><label htmlFor="b">Short brief</label><input id="b" name="brief" maxLength={500} placeholder="One or two sentences" /></div>
      <div className="grid grid-3">
        <div><label htmlFor="m">Mode</label><select id="m" name="mode"><option value="free">Free</option><option value="paid">Paid (sandbox)</option></select></div>
        <div><label htmlFor="v">Visibility</label><select id="v" name="visibility"><option value="public">Public</option><option value="private">Private (invite)</option></select></div>
        <div><label htmlFor="z">Host time zone (IANA)</label><input id="z" name="timeZone" defaultValue="Europe/London" required /></div>
      </div>
      <div className="grid grid-2">
        <div><label htmlFor="s">Start (host local)</label><input id="s" name="startLocal" type="datetime-local" defaultValue={`${next(1)}T06:00`} required /></div>
        <div><label htmlFor="e">End (host local, exclusive)</label><input id="e" name="endLocal" type="datetime-local" defaultValue={`${next(7)}T20:00`} required /></div>
      </div>
      <div className="grid grid-3">
        <div><label htmlFor="g">Goals (comma-separated)</label><input id="g" name="goals" defaultValue="5, 10, 20, 40" /></div>
        <div><label htmlFor="gu">Goal unit</label><select id="gu" name="goalUnit"><option value="km">km</option><option value="mi">mi</option></select></div>
        <div><label htmlFor="gr">Upload grace (hours)</label><input id="gr" name="graceHours" type="number" defaultValue={24} min={0} max={72} /></div>
      </div>
      <label className="check"><input type="checkbox" name="lateEntry" defaultChecked /> Allow late entry (only runs after joining count)</label>
      <details><summary className="small">Paid sandbox parameters</summary><div className="grid grid-3"><div><label htmlFor="cu">Currency</label><input id="cu" name="currency" defaultValue="USD" /></div><div><label htmlFor="en">Entry</label><input id="en" name="entry" defaultValue="10" /></div><div><label htmlFor="fp">Fee % of forfeits</label><input id="fp" name="feePct" defaultValue="15" /></div></div></details>
      <button className="btn">Create draft</button>
      <p className="tiny muted" style={{ margin: 0 }}>Times are resolved once to UTC. If a time falls in a daylight-saving gap or overlap, the draft page shows the resolved time before you publish.</p>
    </form>
  );
}
