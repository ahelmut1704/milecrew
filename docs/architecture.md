# Architecture map

```
 ┌───────────────┐   HTTPS JSON (Bearer token)   ┌──────────────────────────────────────────┐
 │ apps/mobile   │ ────────────────────────────▶ │ apps/web (Next.js 16, Node runtime)       │
 │ Expo SDK 58   │                               │  • public pages (SSR) + share images      │
 │  recorder     │ ◀── deep links milecrew://    │  • /api/* route handlers                  │
 │  offline queue│     https://<host>/c|/i/...   │  • /ops, /host (server actions)           │
 └───────────────┘                               │  • /sandbox/checkout (FakePay page)       │
        ▲ shares                                 └──────────────┬───────────────────────────┘
        │                                                       │ calls
 ┌──────┴────────┐                               ┌──────────────▼───────────────────────────┐
 │ packages/core │  pure TS, imported by all ──▶ │ packages/server                           │
 │ rules, money, │                               │  services: auth, challenges, enrollments, │
 │ time, i18n,   │                               │  activities/review, finalize/settlement,  │
 │ tokens, zod   │                               │  payments(FakePay), ledger, markets,      │
 └───────────────┘                               │  rewards, membership, notifications,      │
                                                 │  reports, privacy, ops; jobs/run.ts       │
                                                 └──────────────┬───────────────────────────┘
                                                                │ SET LOCAL ROLE mc_app (RLS) | mc_service
                                                 ┌──────────────▼───────────────────────────┐
                                                 │ PostgreSQL: constraints, RLS, append-only │
                                                 │ ledger + audit log, balanced-txn trigger  │
                                                 └───────────────────────────────────────────┘
```

## Key decisions

- **All privileged decisions run on the server.** Clients send intents (join, submit run, appeal); eligibility, credit, review, settlement and market checks are computed in `packages/server` using rules in `packages/core`.
- **Database roles per transaction.** `tx(actor, fn)` sets `ROLE mc_app` plus `app.user_id`/`app.roles`, so row-level security applies to runner and staff requests. Multi-party/financial operations (finalization, settlement, checkout, webhooks) run as `mc_service` *after* the server authorizes the actor. `mc_app` cannot write ledgers, settlements, payouts, payment events or market policies at all; reviewers can only *propose* adjustments (RLS policy).
- **Auth**: email one-time code (6 digits, hashed, 10 min, 5 attempts, rate-limited), opaque session tokens stored hashed (cookie on web, SecureStore on device). This is a self-contained replacement for a managed auth service; Supabase Auth/Storage can replace `services/auth.ts` and `services/storage.ts` behind the same functions (see `decisions.md`).
- **Canonical units**: integer meters, integer minor currency units, `timestamptz` UTC. Display conversion only in `core/units.ts` and `core/settlement.ts#formatMoney`.
- **Time**: challenges store host IANA zone, wall times and resolved UTC instants. DST gaps/overlaps are resolved at draft creation and shown to the host (`core/time.ts#resolveWallTime`).
- **Idempotency**: `(user_id, client_id)` on activities, `(challenge_id, user_id)` on enrollments, `(enrollment_id, activity_id)` on credits, `(provider, event_id)` on payment events, `idempotency_key` on ledger transactions, payouts, adjustments, cause entries; `dedupe_key` on messages and product events; one settlement per challenge; advisory lock around finalization.
- **Ledger**: double entry, signed amounts, per-transaction balance enforced by a deferred constraint trigger, update/delete forbidden by trigger. Accounts: `provider_clearing`, `pool:<challenge>`, `user:<id>:payable`, `platform:fees`, `platform:adjustments`.

## State machines (core/states.ts, enforced server-side)

- Challenge: `draft → published → active → review → finalized`; `cancelled` from draft/published/active/review.
- Enrollment: `registered → active → completed | missed`; `cancelled`, `disqualified`; `missed → completed` only via audited late approval.
- Activity: `submitted → pending_review → accepted | rejected`; reversals `accepted ↔ rejected` only by reviewer/appeal (audited).
- Payment: `created → authorized → captured → refunded`; `failed`, `expired`, `cancelled`.
- Reward entitlement `reserved → earned | void`; fulfillment `pending → issued → claimed | expired | failed`.
- Membership `trial → active ↔ grace → expired`, `cancelled`, `refunded`.

## Running / verification flow

Phone GPS fixes → persisted locally on every fix (`mobile/lib/recorder.ts`) → on finish, an upload payload with a device `clientId` goes to the offline queue → `POST /api/activities` (retry-safe) → server recomputes distance from points, derives time-stamped segments (no coordinates leave the restricted `activity_traces` table), runs explainable anomaly checks and duplicate detection → credits each compatible enrollment with only the in-window, after-join portion → accepted credits count; pending show as provisional → finalization after upload grace (and review window) decides results from approved credits only.

## Integrations actually used

| Integration | Status |
|---|---|
| Expo `expo-location` + `expo-task-manager` | Implemented; config verified against the installed SDK 58 plugin source. Needs real-device testing. |
| Email | Outbox transport (stored + logged). SMTP/provider adapter not implemented (`notifications.setTransport`). |
| Payments | FakePay sandbox only (same shape a real adapter needs: create checkout, verify signed webhook, refund). |
| Wearables / third-party activity sources | Not integrated and not advertised. `activities.source_external_id` + unique `(source, source_external_id)` are ready for it. |
