import Link from 'next/link';
import { brand, formatDistance, formatGoal, formatInstant, formatMoney, toUnit, type DistanceUnit } from '@milecrew/core';
import { LocalTime } from './LocalTime';

/** The mark: a finish tape crossing a lane line. Original, works at 16px. */
export function Mark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect x="1.5" y="1.5" width="29" height="29" rx="7" fill="currentColor" />
      <path d="M7 24 L25 8" stroke="var(--paper)" strokeWidth="3" strokeLinecap="round" />
      <rect x="4" y="13.5" width="24" height="5" rx="1" fill="var(--tape)" transform="rotate(-8 16 16)" />
    </svg>
  );
}

export function Wordmark() {
  return <Link href="/" className="wordmark" aria-label={`${brand.name} home`}><Mark />{brand.wordmark}</Link>;
}

/** Mode icons: original glyphs so state is never color-only. */
export function ModeIcon({ mode }: { mode: string }) {
  const p = { width: 14, height: 14, viewBox: '0 0 16 16', 'aria-hidden': true } as const;
  if (mode === 'sponsor') return <svg {...p}><path d="M8 1 L15 8 L8 15 L1 8 Z" fill="currentColor" /></svg>;
  if (mode === 'cause') return <svg {...p}><path d="M8 14 C2 9 1 6 3.5 3.5 C5.5 1.8 7.4 3 8 4.5 C8.6 3 10.5 1.8 12.5 3.5 C15 6 14 9 8 14 Z" fill="currentColor" /></svg>;
  if (mode === 'paid') return <svg {...p}><circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M8 4 V12 M5.5 6 H9.5 A1.5 1.5 0 0 1 9.5 9 H6.5 A1.5 1.5 0 0 0 6.5 12 H10.5" stroke="currentColor" strokeWidth="1.4" fill="none" /></svg>;
  return <svg {...p}><circle cx="5" cy="8" r="3" fill="currentColor" /><circle cx="11" cy="8" r="3" fill="none" stroke="currentColor" strokeWidth="2" /></svg>;
}
export const MODE_LABEL: Record<string, string> = { free: 'Free crew challenge', sponsor: 'Sponsor reward', cause: 'Run for a cause', paid: 'Paid entry · sandbox' };
export function ModeChip({ mode }: { mode: string }) {
  return <span className={`chip ${mode === 'paid' ? 'test' : mode === 'free' ? '' : 'tape'}`}><ModeIcon mode={mode} />{MODE_LABEL[mode] ?? mode}</span>;
}

const VIEW_META: Record<string, { label: string; cls: string; glyph: string }> = {
  upcoming: { label: 'Upcoming', cls: '', glyph: '◷' },
  open: { label: 'Open for entry', cls: 'solid', glyph: '→' },
  closed_to_entry: { label: 'Closed to entry', cls: '', glyph: '■' },
  joined: { label: 'Joined · starts soon', cls: 'ok', glyph: '✓' },
  active: { label: 'In progress', cls: 'tape', glyph: '●' },
  goal_cleared: { label: 'Goal cleared', cls: 'ok', glyph: '✓' },
  awaiting_review: { label: 'Awaiting results', cls: 'warn', glyph: '…' },
  completed: { label: 'Completed', cls: 'ok', glyph: '✓' },
  missed: { label: 'Week finished', cls: '', glyph: '○' },
  cancelled: { label: 'Cancelled', cls: 'bad', glyph: '✕' },
};
export function ViewChip({ view }: { view: string }) {
  const m = VIEW_META[view] ?? { label: view, cls: '', glyph: '' };
  return <span className={`chip ${m.cls}`}><span aria-hidden="true">{m.glyph}</span>{m.label}</span>;
}

/**
 * The finish tape: counted distance (solid), pending review (hatched), goal marker (tape). Readable in one glance.
 * Ticks every 1 km or 1 mi.
 */
export function FinishTape({ approvedM, pendingM, goalM, unit, locale }: { approvedM: number; pendingM: number; goalM: number; unit: DistanceUnit; locale: string }) {
  const max = Math.max(goalM * 1.15, approvedM + pendingM);
  const pct = (m: number) => `${Math.min(100, (m / max) * 100)}%`;
  const perTick = (unit === 'km' ? 1000 : 1609.344) / max * 100;
  const cleared = approvedM >= goalM;
  return (
    <div>
      <div className="tape-track" role="img" aria-label={`${formatDistance(approvedM, unit, locale)} counted${pendingM ? `, ${formatDistance(pendingM, unit, locale)} pending review` : ''}, goal ${formatGoal(goalM, unit, locale)}${cleared ? ', goal cleared' : ''}`}>
        <div className="tape-fill" style={{ width: pct(approvedM) }} />
        {pendingM > 0 && <div className="tape-pending" style={{ left: pct(approvedM), width: pct(pendingM) }} />}
        <div className="tape-ticks" style={{ backgroundSize: `${perTick}% 100%` }} />
        <div className="tape-finish" style={{ left: `calc(${pct(goalM)} - 3px)` }} />
      </div>
      <div className="tape-legend" aria-hidden="true">
        <span><i className="a" />Counted {formatDistance(approvedM, unit, locale)}</span>
        {pendingM > 0 && <span><i className="p" />Pending {formatDistance(pendingM, unit, locale)}</span>}
        <span style={{ color: 'var(--tape)', fontWeight: 700 }}>▮ Finish {formatGoal(goalM, unit, locale)}</span>
      </div>
    </div>
  );
}

export function GoalRange({ goals, unit, locale }: { goals: number[]; unit: DistanceUnit; locale: string }) {
  if (!goals.length) return null;
  const s = [...goals].sort((a, b) => a - b);
  return <>{s.length === 1 ? formatGoal(s[0], unit, locale) : `${formatGoal(s[0], unit, locale)} – ${formatGoal(s[s.length - 1], unit, locale)}`}</>;
}

export function ChallengeCard({ c, unit, locale }: { c: any; unit: DistanceUnit; locale: string }) {
  return (
    <Link href={`/c/${c.slug}`} className="card challenge-card">
      <div className="spread"><span className="eyebrow">{c.host_name}</span><ModeChip mode={c.mode} /></div>
      <h3>{c.title}</h3>
      <div className="meta">
        <span><b>Goal</b> <GoalRange goals={c.goals ?? []} unit={unit} locale={locale} /></span>
        <span><b>Ends</b> <LocalTime iso={new Date(c.end_at).toISOString()} hostTz={c.host_time_zone} locale={locale} /></span>
        {c.runners > 0 && <span>{c.runners} {c.runners === 1 ? 'runner' : 'runners'}</span>}
      </div>
      <span className="btn small" style={{ alignSelf: 'flex-start' }}>{new Date(c.start_at) > new Date() ? 'See details' : 'Join this week'} →</span>
      {c.is_test && <span className="chip test" style={{ position: 'absolute', top: -10, right: 16 }}>Test data</span>}
    </Link>
  );
}

/** Fee / payout breakdown for financial modes. Currency code shown to avoid ambiguous symbols. */
export function FeeBreakdown({ pool, locale }: { pool: { currency: string; entryMinor: number; feeBps: number; environment: string }; locale: string }) {
  const m = (x: number) => formatMoney(x, pool.currency, locale, { showCode: true });
  const n = 12, f = 6;
  const forfeit = (n - f) * pool.entryMinor, fee = Math.floor((forfeit * pool.feeBps) / 10000), per = Math.floor((forfeit - fee) / f);
  return (
    <div className="card flat stack" style={{ ['--s' as any]: '10px' }}>
      {pool.environment === 'sandbox' && <div className="chip test">Test money · no real money moves</div>}
      <dl className="kv">
        <dt>Entry</dt><dd>{m(pool.entryMinor)} ({pool.currency} only)</dd>
        <dt>Service fee</dt><dd>{(pool.feeBps / 100).toFixed(pool.feeBps % 100 ? 2 : 0)}% of forfeited entries only</dd>
        <dt>Clear the goal</dt><dd>Your entry back + equal share of the bonus pool</dd>
        <dt>Miss the goal</dt><dd>Entry forfeited</dd>
        <dt>Nobody finishes</dt><dd>Everyone refunded in full, no fee</dd>
        <dt>Cancelled</dt><dd>Full refund</dd>
        <dt>Processing costs</dt><dd>Paid by the platform</dd>
      </dl>
      <p className="small muted" style={{ margin: 0 }}>Example: {n} runners × {m(pool.entryMinor)}, {f} finish → forfeits {m(forfeit)}, fee {m(fee)}, each finisher gets {m(pool.entryMinor + per)} ({m(pool.entryMinor)} back + {m(per)} bonus). Actual amounts depend on how many finish.</p>
    </div>
  );
}

export function Distance({ m, unit, locale }: { m: number; unit: DistanceUnit; locale: string }) {
  return <>{formatDistance(m, unit, locale)}</>;
}
export const unitValue = (m: number, unit: DistanceUnit) => toUnit(m, unit);
export { formatInstant };
