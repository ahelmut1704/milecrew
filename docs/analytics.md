# Analytics: events and cohorts

First-party only (`product_events`). Properties are allow-listed in `core/analytics.ts` (`source, mode, goal_m, channel, locale, units, reason, platform, challenge_slug, step`) — routes, coordinates, emails, tokens, payment data and evidence can't be recorded. Each event has a `dedupe_key`. Staff/demo/test users and test challenges are marked `is_internal` and excluded from reports by default.

| Event | Emitted when | Dedupe |
|---|---|---|
| `landing_view` | visitor arrives through a tracking link `/r/<code>` | anon id + code + hour |
| `signup` | first verified email | user |
| `challenge_join` | enrollment created | enrollment |
| `invite_sent` / `invite_join` | invite link created / enrollment via invite | invite / enrollment |
| `run_submitted`, `run_accepted`, `run_rejected` | activity lifecycle | activity (+decision) |
| `first_accepted_run` | **activation**: first accepted run credited to a challenge | user |
| `goal_cleared` | approved credits reach the goal | enrollment |
| `challenge_finished` / `challenge_missed` | finalization outcome | enrollment |
| `share_export` | runner shares/downloads a result card | card + channel |
| `next_challenge_join` | join of a distinct challenge after having an accepted run elsewhere | enrollment |
| `appeal_opened` / `appeal_resolved` | appeals | appeal |
| `duplicate_detected` | overlapping submission rejected | activity |
| `offline_sync_succeeded` / `offline_sync_failed` | late upload succeeded / 3rd failed retry (client) | activity / client |
| `reward_claimed`, `paid_entry_captured` | financial modes | fulfillment / payment |
| `membership_trial/purchase/renewal/cancel/refund` | membership sandbox | membership period |

## Cohort definitions (implemented in `server/services/reports.ts`)
- **Activation**: `first_accepted_run`.
- **Second-challenge participation**: an accepted run credited to a *distinct* challenge (not the activation challenge), started within 14 days after activation. Counted in unique runners.
- **Week-four activity**: accepted run in days 21–27 after activation (definition in `COHORTS`; dashboard tile not yet built).
- Joins vs. people: `joins` counts enrollments; retention uses unique users; paid entries are labelled "entries, not people".
- Attribution: a touch from `/r/<code>` lasts 30 days, is linked to the account at sign-up on the same device, and is stamped onto the enrollment. Reports group by tracking link (creator, channel).

Pilot hypotheses shown on the dashboard (not enforced): 100 qualified signups, 40 activated, 35% second challenge within 14 days, 2 hosts who want to run again.
