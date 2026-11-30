import { test, expect, devices } from '@playwright/test';
import { db, slugOf, gpsBody, shot } from './helpers';

const { defaultBrowserType: _ignored, ...iphone } = devices['iPhone 13'];
test.use({ ...iphone, timezoneId: 'America/Chicago', locale: 'en-US' });

test('creator link → sign in → pick goal → join; attribution kept; run retry never double-counts; result + share + next week', async ({ page }) => {
  // 1) creator Shorts link opens the exact challenge on a phone browser
  await page.goto('/r/maya-shorts');
  await expect(page).toHaveURL(/\/c\/maya-s-weekly-miles-.*\?ref=maya-shorts/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Maya’s Weekly Miles');
  await expect(page.getByText('Open for entry')).toBeVisible();
  await shot(page, 'web-challenge-mobile');

  // 2) join → sign in with email code → goal → rules → join
  await page.getByRole('link', { name: 'Pick a goal & join' }).click();
  await page.getByLabel('Email').fill('e2e.runner@example.org');
  await page.getByRole('button', { name: 'Send code' }).click();
  const code = (await page.getByTestId('dev-code').locator('b').textContent())!;
  await page.getByLabel('6-digit code').fill(code);
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByRole('heading', { name: 'How far do you want to run this week?' })).toBeVisible();
  await page.getByRole('radio', { name: /^3\.1\s*mi/ }).check(); // 5 km shown as 3.1 mi for a US runner
  await page.getByLabel(/I’ve read the/).check();
  await shot(page, 'web-join-goal-mobile');
  await page.getByRole('button', { name: 'Join the challenge' }).click();
  await expect(page.getByRole('heading', { name: 'You’re in.' })).toBeVisible();
  await shot(page, 'web-joined-mobile');

  const [en] = await db(`select e.id, e.goal_m, e.attribution_code, p.units from enrollments e join users u on u.id=e.user_id join profiles p on p.user_id=u.id where u.email='e2e.runner@example.org'`);
  expect(en).toMatchObject({ goal_m: 5000, attribution_code: 'maya-shorts', units: 'mi' });

  // 3) submit an eligible run (as the app would), then retry the same upload
  await db(`update enrollments set joined_at = now() - interval '3 hours' where id=$1`, [en.id]);
  const body = gpsBody(Date.now() - 2 * 3600_000, 5.3);
  const r1 = await (await page.request.post('/api/activities', { data: body })).json();
  const r2 = await (await page.request.post('/api/activities', { data: body })).json();
  expect(r1.idempotentReplay).toBe(false);
  expect(r2.idempotentReplay).toBe(true);
  const credits = await db(`select count(*)::int n, sum(credited_m)::int m from challenge_credits where enrollment_id=$1`, [en.id]);
  expect(credits[0].n).toBe(1);

  await page.goto('/me');
  await expect(page.getByText('Goal cleared', { exact: false }).first()).toBeVisible();
  await expect(page.getByText(/3\.\d/).first()).toBeVisible(); // miles
  await shot(page, 'web-my-week-mobile');

  // 4) finalize (as ops, after grace) → result → share card → next week
  const [c] = await db(`select id from challenges where slug=$1`, [await slugOf('Maya’s Weekly Miles', 'active')]);
  // Time-travel this challenge past its upload grace (24 h) and review window (48 h). Other runners' pending
  // reviews are left alone; finalization excludes them per the published rules.
  await db(`update challenges set status='review', end_at = now() - interval '4 days', enroll_until = now() - interval '4 days', start_at = now() - interval '10 days' where id=$1`, [c.id]);
  await db(`update enrollments set joined_at = now() - interval '9 days' where challenge_id=$1`, [c.id]);
  const fin = await page.request.get('/api/health');
  expect(fin.ok()).toBeTruthy();
  const { execSync } = await import('node:child_process');
  execSync(`npx tsx -e "import('@milecrew/server').then(async s=>{await s.tx('service',db=>s.finalize.finalizeChallenge(db,'${c.id}'));await s.closePool()})"`, { cwd: '../../packages/server' });
  await page.goto(`/me/result/${en.id}`);
  await expect(page.getByRole('heading', { name: 'Week complete' })).toBeVisible();
  const img = await page.request.get(await page.getByRole('img', { name: /result card/ }).getAttribute('src') as string);
  expect(img.headers()['content-type']).toBe('image/png');
  await shot(page, 'web-result-share-mobile');
  await page.getByRole('link', { name: 'Join next week' }).click();
  await expect(page.getByRole('heading', { name: 'How far do you want to run this week?' })).toBeVisible();
});

test('same deadline in London, Mexico City and Sydney', async ({ browser }) => {
  const slug = await slugOf('Global 10K Week');
  const out: Record<string, string> = {};
  for (const [tz, loc] of [['Europe/London', 'en-GB'], ['America/Mexico_City', 'es-MX'], ['Australia/Sydney', 'en-AU']]) {
    const ctx = await browser.newContext({ timezoneId: tz, locale: loc });
    const p = await ctx.newPage();
    await p.goto(`/c/${slug}`);
    const t = p.locator('dd time').nth(1);
    await expect(t).toHaveAttribute('datetime', /Z$/);
    await expect(t).not.toHaveText('');
    out[tz] = `${await t.getAttribute('datetime')} | ${await t.textContent()}`;
    await ctx.close();
  }
  const isos = new Set(Object.values(out).map((v) => v.split(' | ')[0]));
  expect(isos.size).toBe(1); // one canonical instant
  expect(new Set(Object.values(out).map((v) => v.split(' | ')[1])).size).toBe(3); // three local displays
  expect(out['Europe/London']).toMatch(/GMT|UTC/);
  expect(out['Australia/Sydney']).toMatch(/AEDT|GMT\+11|AEST|GMT\+10/);
});
