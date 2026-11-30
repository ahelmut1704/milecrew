# Role & permission matrix

Roles come from `role_grants` (host grants are scoped to one host profile). Enforcement: server authorization (`requireRole`, ownership checks) **and** Postgres RLS for runner-facing tables.

| Capability | Runner | Host (own profile) | Reviewer | Support | Finance | Admin |
|---|---|---|---|---|---|---|
| Join challenges, record/submit own runs, appeal own rejected runs | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| See own activities, credits, payments, ledger lines | own | own | — | — | — | — |
| See crew list (name + % only) | if enrolled | own challenges | — | — | — | ✓ |
| Create challenge draft, invite links, tracking links | — | ✓ | — | — | — | ✓ |
| Publish a challenge | — | only if `can_publish` | — | — | — | ✓ |
| Aggregate report (small groups masked) | — | ✓ | — | — | — | ✓ |
| Read raw GPS traces / review queue | — | ✗ never | ✓ | — | — | ✓ |
| Accept/reject runs, resolve appeals | — | — | ✓ | — | — | ✓ |
| Propose post-finalization adjustment | — | — | ✓ (automatic on decision) | — | — | ✓ |
| Approve adjustment (not own proposal), process payouts, cause "sent/confirmed" entries | — | — | — | — | ✓ | ✓ |
| Cancel/finalize challenges, approve campaigns, market policy versions, fulfillment status | — | — | — | — | — | ✓ |
| Support cases, hide/suspend profiles | — | — | — | ✓ | — | ✓ |
| Write ledger/settlement/payment tables directly | ✗ (DB grant revoked for `mc_app`) | ✗ | ✗ | ✗ | ✗ | via services only |

Hosts, sponsors and brands never see identities beyond display names in their own crew, routes, payment details or health data. Every privileged change writes `audit_log` (actor, role, reason, timestamp, record, before/after); the table rejects updates and deletes.

# Market capability matrix (seeded sandbox configuration)

Policies are versioned rows in `market_policies`; `/ops/markets` publishes a new version with a reason (audited). Anything not listed is **disabled**. `ZZ` = unknown/unspecified residence (free only).

| Market | Free participation | Sponsor perk | Charity campaign | Paid entry | Withdrawal | Membership |
|---|---|---|---|---|---|---|
| GB | ✓ | sandbox | sandbox | sandbox (USD, GBP) | sandbox | sandbox |
| US | ✓ | sandbox | sandbox | sandbox (USD, GBP) | sandbox | sandbox |
| DE | ✓ | sandbox | sandbox | ✕ | ✕ | sandbox |
| MX | ✓ | ✕ | sandbox | ✕ | ✕ | ✕ |
| AU | ✓ | sandbox | ✕ | ✕ | ✕ | sandbox |
| ZZ / others | ✓ | ✕ | ✕ | ✕ | ✕ | ✕ |

**These are demo settings, not legal conclusions.** Every financial cell needs documented review for the exact program and market before any `live` environment is configured.

## Which country is used

- Locale and device time zone are **never** used for eligibility.
- Free, sponsor, charity, paid entry, membership: the runner's stated residence (`profiles.residence_country`); paid entry requires it to be set.
- Withdrawal: `payout_country` (missing → payout `pending_identity`).
- Checks happen at enrollment, at checkout, again when the payment webhook captures, and at payout.

## Market closure / travel policy (`grandfather_or_refund`)

- Travel changes nothing: residence is not derived from GPS or time zone.
- If a capability is switched off: new enrollments/checkouts are refused immediately (HTTP 451). A payment that completes after the switch is refunded at the capture checkpoint. Entries already captured before the change are settled under their accepted rule version (or refunded in full if the challenge is cancelled). Payouts to a payout country without `withdrawal` stay owed as `blocked_country` — never silently dropped.
- Reward entitlements already earned stay earned; fulfillment can be marked failed/re-issued by ops with a reason.
