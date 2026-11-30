/** Server configuration. Every variable has a safe local default; see .env.example. */
const e = process.env;
export const env = {
  databaseUrl: e.DATABASE_URL ?? 'postgres://milecrew:milecrew@localhost:5432/milecrew',
  appSecret: e.APP_SECRET ?? 'dev-only-secret-change-me-0123456789',
  webUrl: (e.NEXT_PUBLIC_WEB_URL ?? e.WEB_URL ?? 'http://localhost:3000').replace(/\/$/, ''),
  mailTransport: (e.MAIL_TRANSPORT ?? 'outbox') as 'outbox' | 'smtp',
  fakepaySecret: e.FAKEPAY_WEBHOOK_SECRET ?? 'whsec_dev_fakepay',
  /** Hard kill-switch: real-money processing stays off unless explicitly enabled AND market-approved. */
  liveMoneyEnabled: e.LIVE_MONEY_ENABLED === 'true',
  paymentProvider: (e.PAYMENT_PROVIDER ?? 'fakepay') as 'fakepay',
  storageDir: e.STORAGE_DIR ?? './storage',
  traceRetentionDays: Number(e.TRACE_RETENTION_DAYS ?? 90),
  isProduction: e.NODE_ENV === 'production',
  /** Local-only helpers (outbox code reader). Off in production unless DEV_TOOLS=true is set explicitly for local E2E. */
  exposeDevTools: e.DEV_TOOLS === 'true' || (e.NODE_ENV !== 'production' && e.DEV_TOOLS !== 'false'),
  sandboxPayments: e.SANDBOX_PAYMENTS === 'true' || e.NODE_ENV !== 'production',
};
