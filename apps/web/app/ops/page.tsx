import Link from 'next/link';
import { tx, reports, many } from '@milecrew/server';
import { formatMoney } from '@milecrew/core';
export const dynamic = 'force-dynamic';

const pct = (x: number | null) => (x == null ? '—' : `${Math.round(x * 100)}%`);
export default async function Dashboard({ searchParams }: { searchParams: Promise<{ internal?: string }> }) {
  const inc = (await searchParams).internal === '1';
  const [m, failures, queue] = await tx('service', async (db) => [await reports.founderMetrics(db, { includeInternal: inc }), await many<any>(db, `select job, error, started_at from job_runs where status='failed' order by started_at desc limit 5`), await many<any>(db, `select (select count(*)::int from activities where status='pending_review') pending, (select count(*)::int from appeals where status='open') appeals, (select count(*)::int from support_cases where status<>'resolved') support, (select count(*)::int from message_deliveries where status='failed') mail_failed`)] as const);
  const q = queue[0];
  const K = ({ label, value, target }: { label: string; value: React.ReactNode; target?: string }) => <div className="kpi"><div className="eyebrow">{label}</div><div className="num">{value}</div>{target && <div className="target">Pilot hypothesis: {target}</div>}</div>;
  return (
    <>
      <div className="spread"><h1 style={{ fontSize: 44 }}>Founder dashboard</h1><Link href={inc ? '/ops' : '/ops?internal=1'} className="small">{inc ? 'Hide' : 'Include'} demo/staff/test data</Link></div>
      <p className="small muted">{inc ? 'Including internal accounts (demo, staff, test) — not for decisions.' : 'Real users only. Demo, staff and test accounts and test challenges are excluded.'} Targets are hypotheses, not product rules.</p>
      <div className="grid grid-3">
        <K label="Qualified signups" value={m.signups} target={`${m.targets.qualifiedSignups}`} />
        <K label="Activated (1st accepted run)" value={m.activated} target={`${m.targets.activated}`} />
        <K label="2nd challenge ≤14 days" value={pct(m.secondChallengeRate)} target={`${m.targets.secondChallengeRate * 100}%`} />
        <K label="Unique joiners / joins" value={`${m.uniqueJoiners} / ${m.joins}`} />
        <K label="Median hrs to first run" value={m.medianHoursToFirstRun == null ? '—' : Math.round(m.medianHoursToFirstRun)} />
        <K label="Completion rate" value={pct(m.completion.rate)} />
        <K label="Median goal progress" value={pct(m.completion.medianProgress)} />
        <K label="Run rejection rate" value={pct(m.review.rejectionRate)} />
        <K label="Appeals / overturned" value={`${m.review.appealsOpened} / ${m.review.overturned}`} />
      </div>
      <div className="grid grid-2">
        <div className="card flat"><h3>Data-quality signals</h3><dl className="kv small"><dt>Offline syncs ok / failed</dt><dd>{m.dataGaps.sync_ok} / {m.dataGaps.sync_failed}</dd><dt>Duplicates detected</dt><dd>{m.dataGaps.duplicates}</dd><dt>Failed emails</dt><dd>{q.mail_failed}</dd></dl></div>
        <div className="card flat"><h3>Queues</h3><dl className="kv small"><dt>Runs pending review</dt><dd><Link href="/ops/review">{q.pending}</Link></dd><dt>Open appeals</dt><dd>{q.appeals}</dd><dt>Open support cases</dt><dd><Link href="/ops/support">{q.support}</Link></dd></dl></div>
        <div className="card flat"><h3>Sharing & invites (unique runners)</h3><dl className="kv small"><dt>Shared a card</dt><dd>{m.sharing.shareExporters}</dd><dt>Sent an invite</dt><dd>{m.sharing.inviteSenders}</dd><dt>Joined via invite</dt><dd>{m.sharing.inviteJoiners}</dd></dl></div>
        <div className="card flat"><h3>Financial modes (sandbox)</h3><dl className="kv small"><dt>Paid entries (entries, not people)</dt><dd>{m.paidEntries.entriesNotPeople}</dd><dt>Gross entries</dt><dd>{formatMoney(m.paidEntries.grossMinor, 'USD', 'en-US', { showCode: true })}</dd>{m.financialFlows.map((f: any) => <><dt key={f.kind}>{f.kind}</dt><dd>{formatMoney(Number(f.amount), f.currency, 'en-US', { showCode: true })}</dd></>)}</dl></div>
      </div>
      {failures.length > 0 && <div className="card flat"><h3>Recent job failures</h3><ul className="small">{failures.map((f: any, i: number) => <li key={i}><b>{f.job}</b> {new Date(f.started_at).toISOString()} — {String(f.error).split('\n')[0]}</li>)}</ul><Link href="/ops/jobs">All jobs →</Link></div>}
    </>
  );
}
