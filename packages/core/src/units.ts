/** Canonical distance is integer meters. km/mi exist only for display and input. */
export type DistanceUnit = 'km' | 'mi';
export const METERS_PER_MILE = 1609.344;

export function toUnit(meters: number, unit: DistanceUnit): number {
  return unit === 'km' ? meters / 1000 : meters / METERS_PER_MILE;
}

/** Integer meters from a value in km or mi. Rounds half away from zero. */
export function fromUnit(value: number, unit: DistanceUnit): number {
  const m = unit === 'km' ? value * 1000 : value * METERS_PER_MILE;
  return Math.round(m);
}

/** Display format — truncates (floors) to the shown precision so "goal cleared" is never displayed early. */
export function formatDistance(meters: number, unit: DistanceUnit, locale: string, opts: { digits?: number; withUnit?: boolean } = {}): string {
  const digits = opts.digits ?? 1;
  const f = 10 ** digits;
  const v = Math.floor(toUnit(meters, unit) * f + 1e-9) / f;
  const n = new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);
  return opts.withUnit === false ? n : `${n} ${unit}`;
}

/** Goal labels are rounded to nearest (they come from presets like 5 km / 3.1 mi). */
export function formatGoal(meters: number, unit: DistanceUnit, locale: string): string {
  const v = toUnit(meters, unit);
  const digits = Math.abs(v - Math.round(v)) < 0.05 ? 0 : 1;
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(Number(v.toFixed(digits)))} ${unit}`;
}

export function separators(locale: string): { decimal: string; group: string } {
  const parts = new Intl.NumberFormat(locale).formatToParts(12345.6);
  return {
    decimal: parts.find((p) => p.type === 'decimal')?.value ?? '.',
    group: parts.find((p) => p.type === 'group')?.value ?? ',',
  };
}

export type ParseResult = { ok: true; meters: number; value: number } | { ok: false; error: 'empty' | 'invalid' | 'negative' | 'too_large' };

/**
 * Parse a user-typed distance in the runner's locale.
 * "5,5" in de-DE → 5.5 ; "5.5" in en-US → 5.5. We also accept "." as decimal in comma locales
 * when there is exactly one separator and no grouping is plausible (common on phone keyboards).
 */
export function parseDistanceInput(input: string, locale: string, unit: DistanceUnit, maxMeters = 500_000): ParseResult {
  const raw = input.trim().replace(/[\s\u00a0\u202f]/g, '');
  if (!raw) return { ok: false, error: 'empty' };
  if (raw.startsWith('-')) return { ok: false, error: 'negative' };
  const { decimal, group } = separators(locale);
  let normalized: string;
  const decCount = raw.split(decimal).length - 1;
  if (decCount > 1) return { ok: false, error: 'invalid' };
  if (decCount === 1) {
    const [intPart, frac] = raw.split(decimal);
    normalized = `${intPart.split(group).join('')}.${frac}`;
  } else if (decimal === ',' && /^\d+\.\d{1,2}$/.test(raw)) {
    normalized = raw; // "5.5" typed on a German keyboard → treat "." as decimal (no 3-digit group)
  } else {
    // groups only valid as thousand groups
    if (raw.includes(group) && !new RegExp(`^\\d{1,3}(\\${group}\\d{3})+$`).test(raw)) return { ok: false, error: 'invalid' };
    normalized = raw.split(group).join('');
  }
  if (!/^\d+(\.\d+)?$/.test(normalized)) return { ok: false, error: 'invalid' };
  const value = Number(normalized);
  if (!Number.isFinite(value)) return { ok: false, error: 'invalid' };
  const meters = fromUnit(value, unit);
  if (meters > maxMeters) return { ok: false, error: 'too_large' };
  return { ok: true, meters, value };
}

export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(h ? 2 : 1, '0');
  const ss = String(sec).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Pace per unit as m:ss, or null when not meaningful */
export function formatPace(meters: number, movingSeconds: number, unit: DistanceUnit): string | null {
  if (meters < 50 || movingSeconds <= 0) return null;
  const per = movingSeconds / toUnit(meters, unit);
  return `${formatDuration(per)} /${unit}`;
}
