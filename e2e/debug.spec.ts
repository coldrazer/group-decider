import { devices, expect, test } from '@playwright/test';

import { DecisionView } from '../src/contracts';

import { addDraftOption } from './helpers';
import { hostContext, seedDemo } from './seed';

/**
 * Regression tests for the browser-side bugs in DEBUG_LOG.md. Each reproduced the bug
 * against the running app before its fix.
 */

/** Two clicks in the same task: no re-render between them, as on a fast double tap. */
const doubleClick = (label: string) => `(() => {
  const button = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(${JSON.stringify(label)}));
  if (!button) throw new Error('no button ${label}');
  button.click();
  button.click();
})()`;

test('BUG-3: a double tap sends one ballot, one decision, one Decide', async ({
  browser,
  request,
}, testInfo) => {
  const baseURL = testInfo.project.use.baseURL as string;
  const seeded = await seedDemo(baseURL, { voters: false });
  const context = await browser.newContext({ ...devices['Pixel 7'], baseURL });
  const page = await context.newPage();
  const posts: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST') posts.push(new URL(r.url()).pathname);
  });

  await page.goto(`/d/${seeded.slug}`);
  await page.getByLabel('Your name').fill('Sam');
  await page.evaluate(doubleClick('Submit my ballot'));
  await expect(page.getByRole('status').filter({ hasText: 'You’re in ✓' })).toBeVisible();
  await page.waitForTimeout(500);
  const view = DecisionView.parse(await (await request.get(`${baseURL}/api/decisions/${seeded.slug}`)).json());
  expect(view.voters.map((voter) => voter.displayName)).toEqual(['Sam']);
  expect(posts.filter((path) => path.endsWith('/ballot'))).toHaveLength(1);

  await page.goto('/new');
  await page.getByLabel('What are you deciding?').fill('Double tap');
  await addDraftOption(page, 'X');
  await addDraftOption(page, 'Y');
  await page.evaluate(doubleClick('Create and get the link'));
  await expect(page).toHaveURL(/\/d\/[a-z0-9]{8}$/);
  expect(posts.filter((path) => path === '/api/decisions')).toHaveLength(1);

  const host = await (await hostContext(browser, baseURL, seeded)).newPage();
  host.on('request', (r) => {
    if (r.method() === 'POST') posts.push(new URL(r.url()).pathname);
  });
  await host.goto(`/d/${seeded.slug}`);
  await host.getByRole('button', { name: 'Decide', exact: true }).click();
  await host.evaluate(doubleClick('Lock it in'));
  await expect(host).toHaveURL(/\/result$/);
  expect(posts.filter((path) => path.endsWith('/decide'))).toHaveLength(1);
  await Promise.all([context.close(), host.context().close()]);
});

test('BUG-5: Back after Decide shows the decision as decided at once, not a live ballot', async ({
  browser,
  request,
}, testInfo) => {
  const baseURL = testInfo.project.use.baseURL as string;
  const seeded = await seedDemo(baseURL, { voters: false });
  await request.post(`${baseURL}/api/decisions/${seeded.slug}/ballot`, {
    data: { name: 'Sam', votes: {} },
  });
  const host = await (await hostContext(browser, baseURL, seeded)).newPage();
  await host.goto(`/d/${seeded.slug}`);
  await host.getByRole('button', { name: 'Decide', exact: true }).click();
  await host.getByRole('button', { name: 'Lock it in' }).click();
  await expect(host).toHaveURL(/\/result$/);

  await host.goBack();
  // Before the fix the cached ballot (with Decide) stayed up until the next 3 s poll.
  await expect(host.getByRole('heading', { name: 'This one’s decided' })).toBeVisible({
    timeout: 2_000,
  });
  await expect(host.getByRole('button', { name: 'Decide', exact: true })).toHaveCount(0);
  await host.context().close();
});

test('BUG-6: times show in the viewer’s time zone', async ({ browser }, testInfo) => {
  const baseURL = testInfo.project.use.baseURL as string;
  const seeded = await seedDemo(baseURL, { decide: true });
  const context = await browser.newContext({
    ...devices['Pixel 7'],
    baseURL,
    timezoneId: 'Pacific/Kiritimati', // UTC+14: never the same calendar day as UTC's afternoon
  });
  const page = await context.newPage();
  await page.goto(`/d/${seeded.slug}/result`);
  const decided = page.locator('time').first();
  const iso = await decided.getAttribute('datetime');
  const expected = new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Pacific/Kiritimati',
  }).format(new Date(iso ?? ''));
  await expect(decided).toHaveText(expected);
  await expect(decided).not.toContainText('UTC');
  await context.close();
});
