# Operator guide

Sign in at `/signin` with a staff account; the **Ops** link appears in the header.

## Publish a challenge
1. `/ops/challenges` → *New challenge from a preset*. Pick host, mode, visibility, the host's IANA time zone (e.g. `Europe/London`), start/end as **host local** times, goals, upload grace.
2. On the draft page, read the **Daylight-saving check** box if shown: it tells you when a local time didn't exist (moved forward) or happened twice (first occurrence used). Confirm the UTC instants in the details card.
3. Sponsor/cause challenges: approve the campaign in `/ops/rewards` first.
4. Click **Publish** with a short note. Rules are generated from the parameters and saved as version 1; every enrollment records the version accepted. If the start already passed, it goes straight to *active*.
5. Hosts with `can_publish` can publish their own; others submit drafts and you publish them.
6. Next week: **Schedule next week** clones it at the same local times (DST re-resolved) and keeps the crew.

## Review activity
1. `/ops/review` lists runs pending review and open appeals with explainable signals (pace, moving vs. elapsed time, flag codes). Routes are not shown by default.
2. Choose a reason and **Accept** or **Reject**. The runner's screens update immediately; rejections send a notice with the plain reason and an appeal option.
3. Appeals: **Uphold** (the run counts) or **Deny**, with a note. Overturn rates appear on the dashboard — watch them for false positives.
4. Decisions after a challenge was finalized never move money directly: they create a *proposed adjustment* for Finance (`/ops/finance`).

## Cancel a challenge
1. Open it in `/ops/challenges`, type the reason runners will see, click **Cancel challenge**.
2. Effect: enrollments cancelled, reward reservations voided, captured test entries refunded in full (ledger `refund` transactions), runners emailed the reason, audit entry recorded.

## Finalize & settle
- The scheduler (`pnpm jobs --loop`) finalizes automatically once upload grace has passed and no reviews are pending (or the 48 h review window has closed). **Finalize** on the challenge page does the same on demand; *Force* skips the waits (use only for sandbox).
- Paid pools: the page shows a **settlement preview** before posting, then the final settlement, reconciliation (paid + fee = collected) and ledger account balances. Running finalize again is a no-op.
- `/ops/finance`: ledger integrity, payouts (queued / pending identity / blocked country / sent / failed), proposed adjustments (approve or reject; proposer can't approve), webhook log.

## Other screens
`/ops` founder metrics (real users only by default) · `/ops/creators` funnel per tracking link · `/ops/markets` capability versions · `/ops/rewards` campaigns, fulfillments, cause ledger · `/ops/support` cases and profile moderation · `/ops/jobs` job runs + manual tick · `/ops/outbox` local email · `/ops/audit` audit log.
