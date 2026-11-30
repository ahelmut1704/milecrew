'use client';
import { useEffect, useState } from 'react';
import { formatInstant, zoneShortName, remaining } from '@milecrew/core';

/**
 * Renders an instant in the VIEWER's time zone (browser), with the zone named. Server render uses the host zone,
 * then the client swaps in the local zone — same canonical instant, local display.
 */
export function LocalTime({ iso, hostTz, locale, withZone = true, dateOnly = false }: { iso: string; hostTz: string; locale: string; withZone?: boolean; dateOnly?: boolean }) {
  const [tz, setTz] = useState(hostTz);
  useEffect(() => {
    try { setTz(Intl.DateTimeFormat().resolvedOptions().timeZone || hostTz); } catch { /* keep host tz */ }
  }, [hostTz]);
  return <time dateTime={iso} suppressHydrationWarning title={`${formatInstant(iso, hostTz, locale, { withZone: true })} (host time)`}>{formatInstant(iso, tz, locale, { withZone, dateOnly })}</time>;
}

export function ZoneName({ iso, hostTz }: { iso: string; hostTz: string }) {
  const [tz, setTz] = useState(hostTz);
  useEffect(() => { try { setTz(Intl.DateTimeFormat().resolvedOptions().timeZone || hostTz); } catch { /* keep host zone */ } }, [hostTz]);
  return <span suppressHydrationWarning>{tz} ({zoneShortName(new Date(iso), tz)})</span>;
}

/** Big remaining-time display. Updates each minute; no seconds ticking (calm, low motion). */
export function Countdown({ until, label = 'left' }: { until: string; label?: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => { setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  const r = remaining(until, new Date(now ?? Date.parse(until) - 1));
  if (now === null) return <span className="num" aria-live="off">&nbsp;</span>;
  if (r.past) return <span className="num">Time’s up</span>;
  const parts = r.days > 0 ? [[r.days, r.days === 1 ? 'day' : 'days'], [r.hours, 'hr']] : r.hours > 0 ? [[r.hours, 'hr'], [r.minutes, 'min']] : [[r.minutes, 'min']];
  return (
    <span className="num" aria-label={`${parts.map((p) => p.join(' ')).join(' ')} ${label}`}>
      {parts.map(([n, u], i) => <span key={i} style={{ marginRight: 10 }}>{n}<small style={{ fontSize: '0.4em', marginLeft: 3 }}>{u}</small></span>)}
    </span>
  );
}
