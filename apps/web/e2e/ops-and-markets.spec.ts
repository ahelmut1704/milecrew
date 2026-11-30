import { test, expect } from '@playwright/test';
import { apiSignIn, db, slugOf, shot } from './helpers';

test('market enforcement via direct API: DE runner cannot enter paid pool or check out; free join works', async ({ playwright, baseURL }) => {
  const req = await playwright.request.newContext({ baseURL });
  await apiSignIn(req, 'lena@milecrew.test');
  const paid = (await (await req.get(`/api/challenges/${await slugOf('Stake Week (sandbox)')}`)).json());
  const r = await req.post('/api/enrollments', { data: { challengeId: paid.id, goalOptionId: paid.goalOptions[0].id, acceptedRuleVersion: paid.rule.version } });
  expect(r.status()).toBe(451);
  expect((await r.json()).error).toBe('unavailable_in_market');
  // Forge a registered paid enrollment directly and try checkout: still refused at the checkpoint
  const [u] = await db(`select id from users where email='lena@milecrew.test'`);
  const [rv] = await db(`select id from rule_versions where challenge_id=$1`, [paid.id]);
  const [e] = await db(`insert into enrollments(challenge_id,user_id,goal_m,rule_version_id,status) values ($1,$2,15000,$3,'registered') returning id`, [paid.id, u.id, rv.id]);
  const co = await req.post('/api/payments/checkout', { data: { enrollmentId: e.id } });
  expect(co.status()).toBe(451);
  const glob = await (await req.get(`/api/challenges/${await slugOf('Global 10K Week')}`)).json();
  const ok = await req.post('/api/enrollments', { data: { challengeId: glob.id, goalOptionId: glob.goalOptions[0].id, acceptedRuleVersion: glob.rule.version } });
  expect(ok.status()).toBe(200);
  // Unauthenticated writes are refused
  const anon = await playwright.request.newContext({ baseURL });
  expect((await anon.post('/api/activities', { data: {} })).status()).toBe(401);
});

test('private links, stale invites, crew isolation, no routes in public payloads', async ({ page, playwright, baseURL }) => {
  const priv = await slugOf('Southside Thursday Crew');
  expect((await page.goto(`/c/${priv}`))!.status()).toBe(404);
  await page.goto('/i/southside-old');
  await expect(page.getByRole('heading', { name: 'This link can’t be used' })).toBeVisible();
  await expect(page.getByText('This invite has expired.')).toBeVisible();
  await page.goto('/i/southside-thu');
  await expect(page).toHaveURL(/invite=southside-thu/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Southside Thursday Crew');
  const req = await playwright.request.newContext({ baseURL });
  await apiSignIn(req, 'sam@milecrew.test');
  expect((await req.get(`/api/challenges/${priv}/crew`)).status()).toBe(403);
  const pub = await (await req.get(`/api/challenges/${await slugOf('Global 10K Week')}`)).text();
  expect(pub).not.toMatch(/"(lat|lng|points|segments|trace)"/);
  const og = await req.get(`/api/og/challenge/${priv}`);
  expect(og.ok()).toBeTruthy(); // generic card, no private details
  const sitemap = await (await req.get('/sitemap.xml')).text();
  expect(sitemap).not.toContain(priv);
  expect(sitemap).not.toContain('stake-week');
});

test('reviewer approves a flagged run and the runner sees it counted; paid sandbox checkout + settle twice', async ({ page, browser }) => {
  // reviewer
  await page.goto('/signin');
  await page.getByLabel('Email').fill('reviewer@milecrew.test');
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('6-digit code').fill((await page.getByTestId('dev-code').locator('b').textContent())!);
  await page.getByRole('button', { name: 'Verify' }).click();
  await page.waitForURL('**/me');
  await page.goto('/ops/review');
  const card = page.locator('.card', { hasText: 'Diego' }).filter({ hasText: 'evidence' });
  await shot(page, 'ops-review');
  await card.getByRole('button', { name: 'Accept' }).click();
  await expect(page.getByText('Decision saved')).toBeVisible();
  // Diego sees it counted
  const diego = await browser.newContext();
  const dp = await diego.newPage();
  const { apiSignIn: si } = await import('./helpers');
  await si(dp.request, 'diego@milecrew.test');
  await dp.goto('/me');
  await expect(dp.locator('tr', { hasText: 'Evidence' })).toContainText('Counted');
  await diego.close();

  // Ana (GB) enters the open paid sandbox pool through the UI
  const ana = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const ap = await ana.newPage();
  await si(ap.request, 'ana@milecrew.test');
  const slug = await slugOf('Stake Week (sandbox)');
  await ap.goto(`/c/${slug}/join`);
  await ap.getByLabel(/I’ve read the/).check();
  await ap.getByRole('button', { name: 'Continue to test checkout' }).click();
  await ap.getByRole('button', { name: 'Go to test checkout' }).click();
  await expect(ap.getByText('FakePay · sandbox provider')).toBeVisible();
  await expect(ap.getByTestId('pay-status')).toHaveText('created');
  await ap.screenshot({ path: '../../docs/screenshots/web-fakepay.png', fullPage: true });
  await ap.getByRole('button', { name: 'Pay with test card (success)' }).click();
  await ap.waitForURL(new RegExp(`/c/${slug}`));
  await expect(ap.getByRole('heading', { name: 'Your week' })).toBeVisible();
  await ana.close();

  // Admin settles the worked fixture twice
  const adm = await browser.newContext();
  const op = await adm.newPage();
  await si(op.request, 'admin@milecrew.test');
  const [fx] = await db(`select id from challenges where title='Stake Week (sandbox fixture)'`);
  await op.goto(`/ops/challenges/${fx.id}`);
  await expect(op.getByText('Settlement preview (not posted)')).toBeVisible();
  await expect(op.getByText('USD 18.50')).toBeVisible();
  await op.getByRole('button', { name: 'Finalize & settle' }).click();
  await expect(op.getByText('Finalized', { exact: true })).toBeVisible();
  await expect(op.getByText('Settlement (final)')).toBeVisible();
  await expect(op.getByText('✓ equals collected')).toBeVisible();
  await op.screenshot({ path: '../../docs/screenshots/ops-settlement.png', fullPage: true });
  const before = await db(`select count(*)::int n, sum(abs(amount_minor))::bigint s from ledger_entries`);
  await op.getByRole('button', { name: 'Run finalize again (idempotent)' }).click();
  await expect(op.getByText('Already finalized — nothing changed')).toBeVisible();
  expect(await db(`select count(*)::int n, sum(abs(amount_minor))::bigint s from ledger_entries`)).toEqual(before);
  await op.goto('/ops/finance');
  await expect(op.getByText('✓ Ledger balanced')).toBeVisible();
  await op.goto('/ops');
  await op.screenshot({ path: '../../docs/screenshots/ops-dashboard.png', fullPage: true });
  await adm.close();
});
