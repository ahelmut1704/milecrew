/**
 * Editorial seed. Blog posts are DRAFT/DEMO outlines only: they make no factual claims about competitors, earnings,
 * or tests that haven't happened. Each has a "verify before publishing" checklist for fees, payouts, withdrawals,
 * verification date, equipment and country eligibility. Legal pages are placeholders pending legal review.
 */
type A = { slug: string; kind: 'blog' | 'comparison' | 'help' | 'legal'; title: string; summary: string; body: string; status: 'draft' | 'demo' | 'review' | 'published'; indexable: boolean; verifiedOn?: string; locale?: string };

const checklist = `
> **Editorial checklist before publishing** — record the date each fact was verified.
> - Entry fees, service fees and how they are calculated
> - Payout method, minimum withdrawal and real withdrawal times (only what we actually withdrew)
> - Which countries each product is available in
> - Verification method (GPS, wearable, manual) and equipment needed
> - Distinguish: projected bonus · test-money balance · sponsor donation · gift card · paid-out cash
`;

export const ARTICLES: A[] = [
  { slug: 'can-you-get-paid-to-run', kind: 'blog', status: 'demo', indexable: false, title: 'Can you actually get paid to run?', summary: 'What “paid to run” usually means in practice, and the difference between points, perks and cash.',
    body: `**Demo outline — not published.**\n\n## The short answer\nSometimes, in small amounts, and usually not as cash. Most “earn while you run” products pay in points, perks, or entries.\n\n## What to look for\n- Is the reward cash you can withdraw, a gift card, a discount, or points?\n- Who pays for it: a sponsor, the platform, or other runners’ entry fees?\n- Which countries is it available in?\n\n## How ${'MILECREW'} handles this\nFree crew challenges have no money involved. Sponsor rewards and paid-entry pools are available only where a market has been approved, and our paid-entry pool is currently a **sandbox using test money**.\n${checklist}` },
  { slug: 'running-challenges-with-friends-in-different-cities', kind: 'blog', status: 'demo', indexable: false, title: 'Running challenges with friends in different cities', summary: 'How a shared deadline works when your crew lives in three time zones.',
    body: `**Demo outline — not published.**\n\n## One deadline, many clocks\nA challenge has one end time. London sees Sunday 8:00 PM; Mexico City sees 2:00 PM; Sydney sees Monday 7:00 AM. Everyone gets the same amount of week.\n\n## Picking goals that fit\nLet each person pick their own distance. Finishing is personal; the deadline is shared.\n\n## Practical tips\n- Agree on the host’s time zone up front.\n- Send the invite link, not screenshots.\n- Celebrate finishes, not rankings.` },
  { slug: 'how-to-stick-to-a-weekly-running-goal', kind: 'blog', status: 'demo', indexable: false, title: 'How to stick to a weekly running goal', summary: 'Realistic targets, a fixed finish line, and people expecting you.',
    body: `**Demo outline — not published.**\n\n## Choose a goal you’d hit on a busy week\nIf you run 5 km a week now, start at 5 km. Consistency beats ambition.\n\n## Put a finish line on it\nA deadline turns “sometime” into “by Sunday night”.\n\n## Tell a crew\nAccountability works best when it’s kind. Missing a week is information, not failure.\n\n> Run within your limits. Rest when you need to. Nothing here is medical advice.` },
  { slug: 'apps-that-reward-you-for-exercise', kind: 'comparison', status: 'draft', indexable: false, title: 'Apps that reward you for exercise', summary: 'Comparison template — to be filled only with facts we have verified ourselves.',
    body: `**Comparison template — draft. Do not publish until every cell is verified and dated.**\n\n| App | Reward type | Who pays | Cash withdrawal? | Countries | Verification | Verified on |\n|---|---|---|---|---|---|---|\n| _App name_ | _points / perk / cash_ | _sponsor / platform / participants_ | _yes/no + minimum_ | _list_ | _GPS / wearable / manual_ | _YYYY-MM-DD_ |\n\nRules: no competitor facts without a source and a verification date; no estimated earnings; disclose our own product as ours.\n${checklist}` },
  { slug: 'run-for-a-cause-virtual-challenge', kind: 'blog', status: 'demo', indexable: false, title: 'How to run for a cause with a virtual challenge', summary: 'Sponsor commitments, caps, and how to tell a pledge from money actually sent.',
    body: `**Demo outline — not published.**\n\n## Four different numbers\n- **Projected impact** — what would be given if current finishers hold.\n- **Confirmed obligation** — what the sponsor owes after results are final.\n- **Sent** — money actually transferred.\n- **Confirmed by the beneficiary** — the charity says it arrived.\n\nWe show all four separately on every cause challenge.` },
  { slug: 'meaningful-ways-to-earn-money-being-active', kind: 'blog', status: 'demo', indexable: false, title: 'Meaningful ways to earn money by being active', summary: 'Coaching, pacing, events, and the honest limits of reward apps.',
    body: `**Demo outline — not published.**\n\nOutline: coaching certifications, pacing and event staff, club leadership, and why reward apps are a small side benefit at best.\n${checklist}` },

  { slug: 'how-challenges-work', kind: 'help', status: 'published', indexable: true, verifiedOn: '2026-11-30', title: 'How weekly challenges work', summary: 'Join, pick a goal, run before the deadline.',
    body: `1. **Join** a challenge from a link or the Challenges tab.\n2. **Pick a goal** for the week. It’s saved when you join.\n3. **Run** any time inside the window. Only runs after you join count.\n4. **Finish** by reaching your goal before the deadline. The deadline is the same moment for everyone; the app shows it in your time zone.\n5. **Next week** starts fresh. You can pick a different goal.` },
  { slug: 'why-a-run-did-not-count', kind: 'help', status: 'published', indexable: true, verifiedOn: '2026-11-30', title: 'Why didn’t my run count?', summary: 'Common reasons and how to ask for another look.',
    body: `- It was recorded before you joined or outside the challenge window.\n- It overlapped another run you already submitted.\n- Part of it looked like travel by vehicle.\n- The challenge doesn’t accept that kind of run (some only accept in-app GPS).\n\nOpen the run in **Activity** and tap **Ask for another look**. A person reviews every appeal.` },
  { slug: 'offline-runs', kind: 'help', status: 'published', indexable: true, verifiedOn: '2026-11-30', title: 'Running without signal', summary: 'Runs are saved on your phone and sync later.',
    body: `Your run is saved on this device while you record. When you’re back online it syncs automatically. Runs recorded during the challenge can be submitted until the upload grace period ends (shown on the challenge). The grace period extends upload time, not running time.` },
  { slug: 'privacy-and-your-route', kind: 'help', status: 'published', indexable: true, verifiedOn: '2026-11-30', title: 'Who can see my route?', summary: 'Nobody but you — and a reviewer if a run needs checking.',
    body: `Your crew sees your display name and progress percentage. Hosts and sponsors see only totals. Share cards show distance and goal, never a map. Raw GPS traces are kept for a limited time for review and then deleted.` },

  { slug: 'terms', kind: 'legal', status: 'review', indexable: false, title: 'Terms of Service', summary: 'Placeholder pending legal review.', body: `**Placeholder — pending legal review. Not in force.**\n\nThis page will contain the Terms of Service once drafted and approved by counsel for each launch market.` },
  { slug: 'privacy', kind: 'legal', status: 'review', indexable: false, title: 'Privacy Policy', summary: 'Placeholder pending legal review.', body: `**Placeholder — pending legal review. Not in force.**\n\nSummary of current engineering practice (see docs/privacy.md): routes are private; analytics are first-party and exclude location, health, payment and evidence data; you can export or delete your data from Profile.` },
  { slug: 'paid-challenge-rules', kind: 'legal', status: 'review', indexable: false, title: 'Paid challenge rules (sandbox)', summary: 'Sandbox rules for test-money pools.', body: `**Sandbox only. Real-money pools are disabled.** Each paid challenge publishes a versioned rule snapshot that you accept when you join. See the challenge page for the exact version.` },
];
