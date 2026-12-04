import { devices, expect, test, type BrowserContext, type Page } from '@playwright/test';

import { DemoClient } from '../scripts/lib/demo-client';
import { defined } from '../src/lib/defined';

import { addDraftOption, ballotStatus, vote } from './helpers';
import { hostContext, seedDemo } from './seed';

/**
 * Every data screen has five states: loading (a skeleton shaped like the screen), empty,
 * error with Retry, stale (polling keeps failing), and populated, where long names are
 * cut to one line and shown in full on tap. Each is forced here rather than hoped for:
 * the test server honours a `gd_fault` cookie (src/server/faults.ts) for slow and failing
 * pages, and network routes make the API fail on cue.
 */

const STATS_KEY = defined(process.env.STATS_KEY, 'STATS_KEY (set in playwright.config.ts)');

const SCREENS = (slug: string) => [
  {
    path: '/new',
    what: 'this page',
    loading: 'Loading…',
    ready: { role: 'heading', name: 'Start a decision' },
  },
  {
    path: `/d/${slug}`,
    what: 'this decision',
    loading: 'Loading the ballot…',
    ready: { role: 'heading', name: 'Your ballot' },
  },
  {
    path: `/d/${slug}/result`,
    what: 'the result',
    loading: 'Loading the result…',
    ready: { role: 'heading', name: 'Who gave ground' },
  },
  {
    path: `/d/${slug}/receipt`,
    what: 'the receipt',
    loading: 'Loading the receipt…',
    ready: { role: 'button', name: 'Download PNG' },
  },
  {
    path: '/dashboard',
    what: 'your decisions',
    loading: 'Loading your decisions…',
    ready: { role: 'heading', name: 'Your decisions' },
  },
  {
    path: `/dashboard/stats?key=${STATS_KEY}`,
    what: 'the stats',
    loading: 'Loading the stats…',
    ready: { role: 'heading', name: 'Stats' },
  },
];

async function setFault(context: BrowserContext, baseURL: string, fault: 'slow' | 'error' | null) {
  await context.clearCookies({ name: 'gd_fault' });
  if (fault) await context.addCookies([{ name: 'gd_fault', value: fault, url: baseURL }]);
}

const ready = (page: Page, { role, name }: { role: string; name: string }) =>
  page.getByRole(role as 'heading', { name, exact: true }).first();

test.describe('five states', () => {
  let baseURL: string;
  let open: Awaited<ReturnType<typeof seedDemo>>;
  let decided: Awaited<ReturnType<typeof seedDemo>>;

  test.beforeAll(async ({}, testInfo) => {
    baseURL = testInfo.project.use.baseURL as string;
    open = await seedDemo(baseURL);
    decided = await seedDemo(baseURL, { decide: true });
  });

  test('loading: a skeleton shaped like the screen, then the screen', async ({ browser }) => {
    const context = await hostContext(browser, baseURL, decided);
    await setFault(context, baseURL, 'slow');
    const page = await context.newPage();
    for (const screen of SCREENS(decided.slug)) {
      // The ballot screen of a decided decision is the "decided" card; use the open one.
      const path = screen.path === `/d/${decided.slug}` ? `/d/${open.slug}` : screen.path;
      await page.goto(path, { waitUntil: 'commit' });
      const skeleton = page.locator('[data-state="loading"]');
      await expect(skeleton, path).toBeVisible();
      await expect(skeleton).toContainText(screen.loading);
      await expect(ready(page, screen.ready), path).toBeVisible({ timeout: 10_000 });
      await expect(skeleton).toHaveCount(0);
    }
    await context.close();
  });

  test('error: a plain message and Retry, which recovers once the server does', async ({
    browser,
  }) => {
    const context = await hostContext(browser, baseURL, decided);
    const page = await context.newPage();
    for (const screen of SCREENS(decided.slug)) {
      const path = screen.path === `/d/${decided.slug}` ? `/d/${open.slug}` : screen.path;
      await setFault(context, baseURL, 'error');
      await page.goto(path);
      const error = page.getByRole('alert').filter({ hasText: `We couldn’t load ${screen.what}.` });
      await expect(error, path).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Hmm, that didn’t load' })).toBeVisible();
      await setFault(context, baseURL, null);
      await error.getByRole('button', { name: 'Retry' }).click();
      await expect(ready(page, screen.ready), path).toBeVisible();
      await expect(page.locator('[data-state="error"]')).toHaveCount(0);
    }
    await context.close();
  });

  test('empty: every screen says what to do next', async ({ browser }) => {
    const fresh = await browser.newContext({ ...devices['Pixel 7'], baseURL });
    const page = await fresh.newPage();
    await page.goto('/new');
    await expect(page.getByText('Add 2+ options or tap ✨ Suggest')).toBeVisible();
    await page.goto('/dashboard');
    await expect(page.getByText('No decisions yet — start one')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Start a decision' }).last()).toBeVisible();

    const empty = await seedDemo(baseURL, { voters: false });
    await page.goto(`/d/${empty.slug}/result`);
    await expect(page.getByText('No result yet')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back to the ballot' })).toBeVisible();
    await page.goto(`/d/${empty.slug}/receipt`);
    await expect(page.getByText('No receipt yet')).toBeVisible();
    await fresh.close();

    const host = await (await hostContext(browser, baseURL, empty)).newPage();
    await host.goto(`/d/${empty.slug}`);
    await expect(
      host.getByText('Nobody yet. Share the link to get the first vote in.'),
    ).toBeVisible();
    await expect(host.getByRole('button', { name: 'Decide', exact: true })).toBeDisabled();
    await host.context().close();
  });

  test('not found: unknown links are real 404s, skeleton or not', async ({ request }) => {
    // These pages stream behind a loading skeleton, which would fix the status at 200
    // before the page could say "not found"; src/proxy.ts decides it first.
    for (const path of [
      '/d/zzzzzzzz',
      '/d/zzzzzzzz/result',
      '/d/zzzzzzzz/receipt',
      '/d/not-a-slug',
      '/dashboard/stats',
      '/dashboard/stats?key=wrong-wrong-wrong-wrong',
      '/no-such-page',
    ]) {
      const response = await request.get(`${baseURL}${path}`);
      expect(response.status(), path).toBe(404);
      expect(await response.text(), path).toContain('Nothing to decide here.');
    }
    for (const path of [
      `/d/${open.slug}`,
      `/d/${decided.slug}/result`,
      `/d/${decided.slug}/receipt`,
    ]) {
      expect((await request.get(`${baseURL}${path}`)).status(), path).toBe(200);
    }
    // Retyped capitals still find the decision.
    expect((await request.get(`${baseURL}/d/${open.slug.toUpperCase()}`)).status()).toBe(200);
    expect(
      (
        await request.get(`${baseURL}/dashboard/stats?key=${encodeURIComponent(STATS_KEY)}`)
      ).status(),
    ).toBe(200);
  });

  test('stale: after 3 failed polls a banner says so; Retry clears it', async ({ browser }) => {
    const context = await hostContext(browser, baseURL, open);
    const page = await context.newPage();
    await page.goto(`/d/${open.slug}`);
    await expect(page.getByRole('heading', { name: /Who’s voted \(5\)/ })).toBeVisible();

    // Only the poll (GET /api/decisions/<slug>) fails; nothing else is touched.
    const poll = `**/api/decisions/${open.slug}`;
    await page.route(poll, (route) =>
      route.request().method() === 'GET' ? route.abort('internetdisconnected') : route.fallback(),
    );
    const banner = page.getByRole('status').filter({ hasText: 'Can’t reach the server.' });
    await expect(banner).toBeHidden({ timeout: 4_000 }); // one failed poll isn't "stale" yet
    await expect(banner).toBeVisible({ timeout: 15_000 });
    await expect(banner).toContainText('Showing what we had at');
    // The page still works while stale: the ballot is all there.
    await expect(page.getByRole('button', { name: 'Like Sushi Zen', exact: true })).toBeVisible();

    await page.unroute(poll);
    await banner.getByRole('button', { name: 'Retry' }).click();
    await expect(banner).toBeHidden();

    // The dashboard's live panel (polls GET /api/dashboard every 5 s) does the same.
    await page.goto('/dashboard');
    await expect(page.getByRole('list', { name: 'My decisions' })).toBeVisible();
    await page.route('**/api/dashboard*', (route) => route.abort('internetdisconnected'));
    const dashboardBanner = page.getByRole('status').filter({ hasText: 'Can’t reach the server.' });
    await expect(dashboardBanner).toBeVisible({ timeout: 25_000 });
    await page.unroute('**/api/dashboard*');
    await dashboardBanner.getByRole('button', { name: 'Retry' }).click();
    await expect(dashboardBanner).toBeHidden();
    await context.close();
  });

  test('populated: long names fit on one line and show in full on tap', async ({ browser }) => {
    const longOption = 'The Neighbourhood Noodle Bar, Dumpling House & Night Market';
    expect(longOption.length).toBeLessThanOrEqual(60);
    const client = new DemoClient(baseURL);
    const { view, hostToken } = await client.create({
      title: 'Saturday lunch with the whole extended family and friends',
      category: 'food',
      options: [{ name: longOption }, { name: 'Pho' }],
    });
    const context = await hostContext(browser, baseURL, { slug: view.slug, hostToken });
    const page = await context.newPage();
    await page.goto(`/d/${view.slug}`);

    const name = page
      .getByRole('list', { name: 'Options', exact: true })
      .getByRole('button', { name: longOption, exact: true });
    await expect(name).toHaveAttribute('aria-expanded', 'false');
    const cut = () => name.evaluate((element) => element.scrollWidth > element.clientWidth + 1);
    expect(await cut()).toBe(true); // one line, with an ellipsis
    await name.click();
    await expect(name).toHaveAttribute('aria-expanded', 'true');
    expect(await cut()).toBe(false); // the whole name shows
    await name.click();
    await expect(name).toHaveAttribute('aria-expanded', 'false');
    // Short names aren't buttons at all.
    await expect(page.getByRole('button', { name: 'Pho', exact: true })).toHaveCount(0);
    await context.close();
  });
});

test.describe('feedback while things happen', () => {
  test('in-flight buttons spin and ignore repeat taps', async ({ browser }, testInfo) => {
    const baseURL = testInfo.project.use.baseURL as string;
    const context = await browser.newContext({ ...devices['Pixel 7'], baseURL });
    const page = await context.newPage();
    await page.goto('/new');
    await page.getByLabel('What are you deciding?').fill('Board games');
    await addDraftOption(page, 'Catan');
    await addDraftOption(page, 'Codenames');

    let creates = 0;
    await page.route('**/api/decisions', async (route) => {
      creates++;
      await new Promise((resolve) => setTimeout(resolve, 1200));
      await route.continue();
    });
    const create = page.getByRole('button', { name: /Create and get the link|Creating…/ });
    await create.click();
    await expect(create).toHaveAttribute('aria-busy', 'true');
    await expect(create).toHaveText('Creating…');
    await create.click({ force: true }); // a second tap while busy does nothing
    await expect(page).toHaveURL(/\/d\/[a-z0-9]{8}$/);
    expect(creates).toBe(1);
    await context.close();
  });

  test('a vote shows at once, and rolls back with a notice if saving fails', async ({
    browser,
  }, testInfo) => {
    const baseURL = testInfo.project.use.baseURL as string;
    const seeded = await seedDemo(baseURL);
    const context = await browser.newContext({ ...devices['Pixel 7'], baseURL });
    const page = await context.newPage();
    await vote(page, `${baseURL}/d/${seeded.slug}`, {
      name: 'Robin',
      ratings: { 'Pho Saigon': 'Like' },
    });

    await page.route('**/api/decisions/*/ballot', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 600));
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'internal', message: 'Something broke.' } }),
      });
    });
    const like = page.getByRole('button', { name: 'Like Pho Saigon', exact: true });
    const dislike = page.getByRole('button', { name: 'Dislike Pho Saigon', exact: true });
    await dislike.click();
    await expect(dislike).toHaveAttribute('aria-pressed', 'true'); // optimistic: at once
    await expect(ballotStatus(page)).toContainText('Saving…');
    // The save fails: the tap is undone and a notice says so.
    await expect(
      page.getByRole('alert').filter({ hasText: 'Couldn’t save that tap' }),
    ).toBeVisible();
    await expect(dislike).toHaveAttribute('aria-pressed', 'false');
    await expect(like).toHaveAttribute('aria-pressed', 'true');
    await expect(ballotStatus(page)).toContainText('You’re in ✓');

    // And the server never changed: a reload shows the saved 👍.
    await page.unroute('**/api/decisions/*/ballot');
    await page.reload();
    await expect(like).toHaveAttribute('aria-pressed', 'true');
    await context.close();
  });

  test('the reveal: a shuffle then confetti, and neither with reduced motion', async ({
    browser,
  }, testInfo) => {
    const baseURL = testInfo.project.use.baseURL as string;
    const seeded = await seedDemo(baseURL, { decide: true });
    const result = `/d/${seeded.slug}/result`;

    const moving = await browser.newContext({ ...devices['Pixel 7'], baseURL });
    const page = await moving.newPage();
    await page.goto(result);
    await expect(page.getByTestId('confetti')).toBeVisible({ timeout: 3_000 });
    await expect(page.getByTestId('confetti')).toHaveCount(0, { timeout: 6_000 });
    await expect(page.getByRole('heading', { name: 'Pho Saigon', level: 2 })).toBeVisible();
    await moving.close();

    const still = await browser.newContext({
      ...devices['Pixel 7'],
      baseURL,
      reducedMotion: 'reduce',
    });
    const calm = await still.newPage();
    await calm.goto(result);
    const winner = calm.getByRole('heading', { name: 'Pho Saigon', level: 2 });
    await expect(winner).toBeVisible();
    // The winner is there from the first frame, and no confetti ever falls.
    expect(
      await winner.locator('.reveal-final').evaluate((el) => getComputedStyle(el).opacity),
    ).toBe('1');
    await calm.waitForTimeout(2_000);
    await expect(calm.getByTestId('confetti')).toHaveCount(0);
    await still.close();
  });
});
