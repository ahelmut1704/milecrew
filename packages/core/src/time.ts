/**
 * Time-zone handling using only Intl (works on Node, browsers, Hermes with Intl).
 * Published challenge deadlines are stored three ways: host IANA zone, the scheduled wall time,
 * and the resolved UTC instant. Display always derives from the UTC instant.
 */

export type WallTime = string; // 'YYYY-MM-DDTHH:mm'

const dtfCache = new Map<string, Intl.DateTimeFormat>();
function dtf(tz: string): Intl.DateTimeFormat {
  let f = dtfCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    dtfCache.set(tz, f);
  }
  return f;
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Wall clock in tz for an instant, as epoch-ms-as-if-UTC */
function wallMs(instantMs: number, tz: string): number {
  const p = Object.fromEntries(dtf(tz).formatToParts(new Date(instantMs)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
}

/** Offset (ms) of tz at instant: wall - utc */
export function offsetMs(instantMs: number, tz: string): number {
  const base = Math.floor(instantMs / 1000) * 1000;
  return wallMs(base, tz) - base;
}

export function parseWall(w: WallTime): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(w);
  if (!m) throw new Error(`Invalid wall time ${w}`);
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
}

export function formatWall(ms: number): WallTime {
  return new Date(ms).toISOString().slice(0, 16);
}

export type Resolution =
  | { kind: 'exact'; instant: Date }
  | { kind: 'ambiguous'; instant: Date; alternatives: Date[]; note: string }
  | { kind: 'nonexistent'; instant: Date; resolvedWall: WallTime; note: string };

/**
 * Resolve a host's wall time in an IANA zone to a UTC instant.
 * - Ambiguous (DST fall-back): we choose the EARLIER instant (first occurrence), and surface it.
 * - Nonexistent (DST spring-forward gap): we shift forward by the gap length, and surface it.
 * Both are shown to the host before publication.
 */
export function resolveWallTime(wall: WallTime, tz: string): Resolution {
  if (!isValidTimeZone(tz)) throw new Error(`Unknown time zone ${tz}`);
  const W = parseWall(wall);
  const offsets = new Set<number>();
  for (const d of [-36, -12, 0, 12, 36]) offsets.add(offsetMs(W + d * 3600_000, tz));
  const valid = [...offsets].map((o) => W - o).filter((t) => wallMs(t, tz) === W).sort((a, b) => a - b);
  const uniq = [...new Set(valid)];
  if (uniq.length === 1) return { kind: 'exact', instant: new Date(uniq[0]) };
  if (uniq.length > 1) {
    return { kind: 'ambiguous', instant: new Date(uniq[0]), alternatives: uniq.slice(1).map((t) => new Date(t)), note: 'This local time happens twice (clocks go back). The first occurrence is used.' };
  }
  // Gap: use the offset in effect just before the transition
  const before = offsetMs(W - 12 * 3600_000, tz);
  const t = W - before;
  return { kind: 'nonexistent', instant: new Date(t), resolvedWall: formatWall(wallMs(t, tz)), note: 'This local time does not exist (clocks go forward). It was moved to the next valid time.' };
}

export function zoneShortName(instant: Date, tz: string, locale = 'en-US'): string {
  const p = new Intl.DateTimeFormat(locale, { timeZone: tz, timeZoneName: 'short' }).formatToParts(instant);
  return p.find((x) => x.type === 'timeZoneName')?.value ?? tz;
}

/** e.g. "Sun, Dec 6, 8:00 PM GMT" in the viewer's zone and locale */
export function formatInstant(instant: Date | string, tz: string, locale: string, opts: { withZone?: boolean; withWeekday?: boolean; dateOnly?: boolean } = {}): string {
  const d = typeof instant === 'string' ? new Date(instant) : instant;
  return new Intl.DateTimeFormat(locale, {
    timeZone: tz,
    weekday: opts.withWeekday === false ? undefined : 'short',
    month: 'short',
    day: 'numeric',
    hour: opts.dateOnly ? undefined : 'numeric',
    minute: opts.dateOnly ? undefined : '2-digit',
    timeZoneName: opts.withZone && !opts.dateOnly ? 'short' : undefined,
  }).format(d);
}

export function formatWeekdayTime(instant: Date | string, tz: string, locale: string): string {
  const d = typeof instant === 'string' ? new Date(instant) : instant;
  return new Intl.DateTimeFormat(locale, { timeZone: tz, weekday: 'long', hour: 'numeric', minute: '2-digit' }).format(d);
}

export type Remaining = { totalMs: number; days: number; hours: number; minutes: number; past: boolean };
export function remaining(until: Date | string, now: Date = new Date()): Remaining {
  const ms = new Date(until).getTime() - now.getTime();
  const abs = Math.max(0, ms);
  return { totalMs: ms, days: Math.floor(abs / 86_400_000), hours: Math.floor((abs % 86_400_000) / 3_600_000), minutes: Math.floor((abs % 3_600_000) / 60_000), past: ms <= 0 };
}

/** Add whole calendar days to a wall time (used to schedule next week at the same local time). */
export function addDaysWall(w: WallTime, days: number): WallTime {
  return formatWall(parseWall(w) + days * 86_400_000);
}

/** Device defaults: never used to infer legal identity or paid eligibility. */
export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}
