import { en, type MessageKey } from './en';
import { de } from './de';

export const LOCALES = ['en', 'de'] as const;
export type AppLocale = (typeof LOCALES)[number];
export const catalogs: Record<AppLocale, Record<string, string>> = { en, de };
export type { MessageKey };

/** Pick a supported UI language from a BCP-47 tag (e.g. 'de-AT' → 'de'). Region is kept for number/date formatting. */
export function supportedLanguage(tag: string | undefined | null): AppLocale {
  const base = (tag ?? 'en').toLowerCase().split(/[-_]/)[0];
  return (LOCALES as readonly string[]).includes(base) ? (base as AppLocale) : 'en';
}

type Vars = Record<string, string | number>;
type PluralBase<K> = K extends `${infer B}_one` ? B : never;
export type PluralKey = PluralBase<MessageKey>;

export function createT(locale: string) {
  const lang = supportedLanguage(locale);
  const cat = catalogs[lang];
  const pr = new Intl.PluralRules(locale);
  const interpolate = (s: string, vars?: Vars) =>
    vars ? s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] === undefined ? `{${k}}` : typeof vars[k] === 'number' ? new Intl.NumberFormat(locale).format(vars[k] as number) : String(vars[k]))) : s;
  function t(key: MessageKey, vars?: Vars): string {
    return interpolate(cat[key] ?? en[key] ?? key, vars);
  }
  function tp(base: PluralKey, count: number, vars?: Vars): string {
    const cat2 = pr.select(count);
    const key = `${base}_${cat2}` as MessageKey;
    const s = cat[key] ?? cat[`${base}_other`] ?? en[`${base}_other` as MessageKey];
    return interpolate(s, { count, ...vars });
  }
  return { t, tp, lang, locale };
}

/** Human "2 days 4 hr" style remaining time, localized */
export function formatRemaining(ms: number, locale: string): string {
  const { tp } = createT(locale);
  const abs = Math.max(0, ms);
  const d = Math.floor(abs / 86_400_000);
  const h = Math.floor((abs % 86_400_000) / 3_600_000);
  const m = Math.floor((abs % 3_600_000) / 60_000);
  if (d > 0) return `${tp('time.days', d)} ${tp('time.hours', h)}`;
  if (h > 0) return `${tp('time.hours', h)} ${tp('time.minutes', m)}`;
  return tp('time.minutes', m);
}
