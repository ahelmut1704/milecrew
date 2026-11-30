# Verification report

Environment: Linux container, Node 22, PostgreSQL 16, Chromium (Playwright 1.56). No phone hardware, app-store accounts, payment provider, email provider or legal review was available.

## Automated and passing

| Suite | Count | Covers |
|---|---|---|
| `pnpm test:core` | 45 | DST gap/overlap (US, EU, Sydney), half-hour zones, one deadline in 3 zones; locale decimal parsing (en/de/fr) and km↔mi; boundary crediting (start/end/late join, exclusive end, no-split policy, grace window); financial source rules; anomaly flags incl. single-outlier tolerance; duplicate overlap; **worked fixture $18.50**, remainder cents, nobody/everyone finishes, cancellation, JPY, 3,440-case reconciliation fuzz; state machines; German catalog completeness + placeholders; plurals; market evaluation defaults |
| `pnpm test:server` (real Postgres) | 25 | Primary journey (tracking link → code sign-in → join with attribution → run → **retry not double-counted** → finalize → share → next week, events + emails); host publishing rights; review approve/reject/appeal and illegal transitions; duplicate source resolution; **concurrent settlement ×3 then repeat: ledger unchanged and balanced**; payouts incl. failure retry and pending identity; duplicate/forged/stale webhooks; late approval → finance-approved adjustment (reviewer can't post money, RLS blocks forging); market switch-off blocking enrollment and checkout, refund at capture; DE/MX blocked, free still works; sponsor perk eligibility; **RLS isolation** (own activities only, no traces, no others' ledger, no ledger writes); private link + stale invite + cross-crew isolation; no coordinates in public payloads; export/delete; cancellation with refunds; **notification retry**, dedupe, quiet hours, reminder opt-out; **offline submission inside/outside grace**; DST surfaced on drafts; concurrent free finalization; audit immutability; reports exclude internal accounts; small-group masking; sponsor slot → fulfillment → single claim; cause projected vs confirmed; membership trial/cancel/expire |
| `pnpm test:e2e` (production build, Chromium) | 5 | iPhone-sized browser: creator link → challenge → sign in → goal in miles → join → run + retry → My week → result + 9:16 card → next week; same deadline rendered in London/Mexico City/Sydney; **direct API** market enforcement (451) incl. forged enrollment checkout; private/expired invites, 403 crew API, sitemap excludes private/test; reviewer UI approval reflected on runner's screen; FakePay checkout via UI; **settle twice in UI with identical ledger** |
| `pnpm lint`, `pnpm typecheck` | — | ESLint flat config, zero warnings; tsc clean in all four packages |
| Expo web export | — | Whole app bundles with Metro (SDK 58); screenshots captured from it |

## Acceptance checklist (spec §14)

1–10: all demonstrated by the suites above. Item 4's "same eligibility in miles and kilometres" is shown by integer-meter storage and display tests. Item 10 is covered: cancellation (ops test), notification retry (ops test), duplicate submission (review test + E2E retry), offline upload inside grace (ops test).

## Not verified / depends on something outside this environment

| Area | What's needed |
|---|---|
| Background GPS, screen lock, foreground↔background, pause/resume on device, app-kill recovery, permission revoked mid-run | Real iOS and Android devices with dev builds (`npx expo run:ios / run:android`). The recorder persists every fix and re-attaches on restart, but none of this is device-tested. Prebuild/native compile was not run here. |
| iOS/Android store builds, universal/app links | Apple/Google developer accounts, a real domain hosting `apple-app-site-association` and `assetlinks.json` (not yet served). |
| Email delivery | An email provider adapter (only the local outbox exists). Push notifications not implemented. |
| Real payments, payouts, identity checks | A provider account and adapter, plus the legal/commercial review for the exact program and markets. Real-money modes stay disabled. |
| Sponsor and charity campaigns | Real sponsor/beneficiary agreements; fulfillment codes are test codes. |
| Legal pages, rules wording, market approvals | Counsel review per market; current pages are placeholders marked "pending legal review". |
| German | Native-speaker review of `core/src/i18n/de.ts`. |
| Accessibility | Semantic roles, labels, ≥44–52 px targets, reduced motion and non-color state cues are implemented; no screen-reader pass on real devices yet. |

## Known gaps (not built yet)

- Evidence **file upload endpoint** (private storage + signed URLs exist in `services/storage.ts`; the upload route and app picker don't).
- Scheduled **trace-retention purge** job (`retain_until` is stored; the delete job isn't scheduled).
- Week-four activity tile; membership UI (API + tests only); host "request publish" notification to ops (drafts show in `/ops/challenges`).
- Rate limiting is per-route in Postgres; no WAF/bot protection.
- Next dev server on this container entered a hot-reload loop when a browser connected; production mode (`next build && next start`) is unaffected and is what E2E uses. Not reproduced on a normal workstation.

## Screenshots (`docs/screenshots/`)

App: `app-today`, `app-challenges`, `app-join`, `app-run`, `app-activity`, `app-profile`, `app-de-today`, `app-de-activity`, `app-sam-*`. Web: `web-home-desktop`, `web-challenge-mobile`, `web-join-goal-mobile`, `web-joined-mobile`, `web-my-week-mobile`, `web-result-share-mobile`, `web-fakepay`, `web-cause-challenge`, `web-sponsor-challenge`, `share-card-story`, `share-card-wide`. Ops/host: `ops-dashboard`, `ops-review`, `ops-settlement`, `ops-markets`, `ops-creators`, `ops-challenges`, `host-console`.
