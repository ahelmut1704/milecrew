# MILECREW — weekly running challenges, worldwide

> **MILECREW is a working title** pending trademark and domain checks. Rename it in one place: `packages/core/src/brand.ts` (or the `NEXT_PUBLIC_BRAND_*` / `EXPO_PUBLIC_BRAND_*` env vars). Colors live in `packages/core/src/tokens.ts`.

Pick a realistic weekly distance, join a crew from anywhere, run before the shared deadline, see the result, share it, and come back next week. The primary business question — *do people return for a second week with their crew?* — is measurable by creator, acquisition link, challenge mode and market (`/ops`, `/ops/creators`).

| Part | Path | What it is |
|---|---|---|
| Runner app | `apps/mobile` | Expo (SDK 58) React Native app: Today · Challenges · Activity · Profile, GPS run recorder, offline upload queue, deep links, English + German |
| Website + API + ops | `apps/web` | Next.js 16: public site, challenge/host/invite pages, web join flow, share cards, blog/help/legal, JSON API for the app, operations console (`/ops`), host console (`/host`), FakePay sandbox checkout |
| Domain logic | `packages/core` | Pure TypeScript shared by app, web and server: eligibility & credit rules, settlement math, DST-safe time, units/locale parsing, state machines, market evaluation, i18n catalogs, design tokens, schemas |
| Server | `packages/server` | Postgres services (all privileged decisions), migrations runner, seed, scheduler jobs, integration tests |
| Schema | `db/migrations/001_core.sql` | Tables, constraints, row-level security, append-only ledger and audit log |
| Docs | `docs/` | Architecture, permission & market matrices, operator guide, analytics, privacy, decisions, verification report, screenshots |

## Setup (one sequence, no production credentials)

Requirements: Node 22+, pnpm 10, PostgreSQL 14+ (16 tested) running locally.

```bash
cp .env.example .env && cp .env.example apps/web/.env.local
```

Create a database role matching `.env` (only needed once):

```bash
sudo -u postgres psql -c "CREATE ROLE milecrew LOGIN SUPERUSER PASSWORD 'milecrew';"
```

Install, create databases, migrate and seed:

```bash
pnpm bootstrap
```

Run the website, API and consoles:

```bash
pnpm dev:web
```

Run the scheduler (lifecycle, finalization, reminders, payouts, email dispatch) — once, or every minute with `--loop`:

```bash
pnpm jobs
```

Run the mobile app (set `EXPO_PUBLIC_API_URL` to your machine's LAN address for a physical device):

```bash
pnpm dev:mobile
```

Other commands:

```bash
pnpm db:reset
```
```bash
pnpm db:migrate
```
```bash
pnpm lint
```
```bash
pnpm typecheck
```
```bash
pnpm test
```
```bash
PW_CHROMIUM_PATH=/path/to/chrome pnpm test:e2e
```

`pnpm test` runs 45 domain unit tests and 25 Postgres integration tests (they recreate the `milecrew_test` database schema). `pnpm test:e2e` resets the dev database, builds the web app, starts it in production mode with local-only helpers, and runs 5 browser journeys. `PW_CHROMIUM_PATH` is only needed if Playwright's bundled browser isn't installed.

## Demo accounts (all demo data, sign in with the email; the code appears on screen in local dev and in `/ops/outbox`)

| Email | Who | Notes |
|---|---|---|
| `ana@milecrew.test` | Runner, London, km, GB | 6.2 of 10 km this week; completed last week |
| `diego@milecrew.test` | Runner, Mexico City, km, MX | Pending evidence run; rejected duplicate with open appeal |
| `sam@milecrew.test` | Runner, Sydney, **miles**, AU | Rejected (vehicle-speed) run eligible for appeal |
| `lena@milecrew.test` | Runner, Berlin, **German UI**, DE | Goal cleared; paid entry unavailable in DE |
| `maya@milecrew.test` | Host (creator, can publish) | `/host` |
| `southside@milecrew.test` | Host (club, cannot publish) | Drafts need ops approval |
| `reviewer@milecrew.test` | Reviewer only | `/ops/review` |
| `admin@milecrew.test` | Admin + finance | Everything in `/ops` |
| `stake1…12@milecrew.test` | Paid-pool fixture runners | 12 × $10, 6 finish → $18.50 per finisher |

Seeded challenges (times relative to "now"): this week's public creator challenge, last week's completed edition, next week's scheduled edition, a private crew challenge (invite `/i/southside-thu`, expired invite `/i/southside-old`), a global public challenge, a sponsor reward challenge (first 20 finishers), a capped cause challenge ($2/finisher up to $200), an open paid sandbox pool, and the ended paid fixture awaiting settlement. Creator tracking links: `/r/maya-shorts`, `/r/maya-tiktok`, `/r/southside-ig`.

## What's sandboxed

All money is **test money** through **FakePay**, a sandbox provider with hosted checkout, signed webhooks and duplicate deliveries. Live money requires `LIVE_MONEY_ENABLED=true` *and* a market policy with `environment: live` and an approval reference — neither exists. Sponsors and beneficiaries in the seed are fictitious and labelled "(demo)". Reward codes are `TEST-…`. See `docs/verification.md` for exactly what was verified and what still needs real devices, credentials, approvals and legal review.
