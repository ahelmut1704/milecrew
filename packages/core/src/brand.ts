/**
 * Brand configuration — the ONE place to rename the product.
 * MILECREW is a working title pending trademark and domain checks.
 * Each value can be overridden at build time via env (NEXT_PUBLIC_* for web, EXPO_PUBLIC_* for mobile).
 */
const env = (k: string): string | undefined => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const p = (globalThis as any).process?.env;
    return p?.[`NEXT_PUBLIC_${k}`] ?? p?.[`EXPO_PUBLIC_${k}`] ?? undefined;
  } catch {
    return undefined;
  }
};

export const brand = {
  name: env('BRAND_NAME') ?? 'MILECREW',
  /** Wordmark is rendered as text + the "finish tape" mark; see tokens.ts */
  wordmark: env('BRAND_WORDMARK') ?? 'MILECREW',
  tagline: env('BRAND_TAGLINE') ?? 'One week. Your distance. Your crew.',
  supportEmail: env('BRAND_SUPPORT_EMAIL') ?? 'support@milecrew.example',
  webUrl: (env('WEB_URL') ?? 'http://localhost:3000').replace(/\/$/, ''),
  appScheme: env('APP_SCHEME') ?? 'milecrew',
  social: {
    instagram: env('SOCIAL_INSTAGRAM') ?? 'https://instagram.com/milecrew.example',
    tiktok: env('SOCIAL_TIKTOK') ?? 'https://tiktok.com/@milecrew.example',
    youtube: env('SOCIAL_YOUTUBE') ?? 'https://youtube.com/@milecrew.example',
  },
  legalEntity: env('BRAND_LEGAL_ENTITY') ?? 'MILECREW (working title) — legal entity TBD',
} as const;

export type Brand = typeof brand;
