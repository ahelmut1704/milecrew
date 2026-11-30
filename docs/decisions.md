# Decisions and assumptions

1. **Greenfield TypeScript monorepo** (pnpm, hoisted linker for Expo). Packages export TypeScript source; Next and Metro transpile it — no build step for shared code.
2. **Plain PostgreSQL instead of hosted Supabase for local**: everything runs with only Postgres, no Docker. The RLS model (`mc_app` ≈ Supabase `authenticated`, `mc_service` ≈ `service_role`, `app.user_id` ≈ `auth.uid()`) maps directly if the team moves to Supabase; auth (`services/auth.ts`) and storage (`services/storage.ts`) are the swap points.
3. **Email one-time codes only.** No social login, so Sign in with Apple isn't triggered by App Review guideline 4.8 as I understand it — re-check the current guideline before submission. Platform sign-in can be added behind `verifyCode`'s account-linking path.
4. **Paid pools use one shared goal; overlapping paid entries are refused.** Free challenges allow several goals and one run can count toward several compatible free challenges.
5. **Boundary policy**: GPS runs credit only the in-window, after-join portion (linear inside a seconds-long segment); runs without split data must lie fully inside the window. Never estimated from elapsed time.
6. **Disqualified entries forfeit** like misses. **Remainder cents** go to the earliest finishers. **Fee is on forfeits only** and rounds down. **Payment processing costs** are absorbed by the platform. **Late approvals** after settlement are paid by the platform (entry + original per-finisher bonus) via finance-approved adjustment; there are no clawbacks — a disputed completion only holds unsent payouts.
7. **Review window**: 48 h after upload grace. After that, finalization proceeds and still-pending runs are excluded (and become adjustments if approved later).
8. **Anomaly rules** are deliberately conservative: a single bad GPS fix never flags a run; flags need ≥3 consecutive fast readings totalling ≥60 s, or a whole-run average beyond 6.5 m/s. Evidence uploads always go to a person.
9. **Self-reported (manual) runs** count for free challenges that accept them, labelled "Self-reported"; never for sponsor or paid modes.
10. **Android background location**: a user-started run uses a location foreground service; no `ACCESS_BACKGROUND_LOCATION` (verified in the SDK 58 plugin source that the flag would add it).
11. **Paid checkout happens on the web** (FakePay hosted page), opened from the app. Before any real money, app-store payment rules for the exact program must be reviewed; a real-money mode may need web-only distribution or may not be allowed at all in some markets.
12. **Membership** is sandbox billing only (`channel='sandbox'`); App Store / Play billing isn't integrated.
13. **German** covers the runner app and email templates. The website is English-only, so no `hreflang` pages are emitted (the sitemap supports alternates once translated articles exist).
14. **No photography** ships: none is licensed. The identity relies on type, the finish-tape motif and the ultramarine accent.
15. **Dev-only helpers** (`/api/dev/latest-code`, FakePay simulator, CORS for the Expo web preview) are gated by env flags and off in production by default.
