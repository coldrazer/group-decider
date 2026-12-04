import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { devices, expect, test, type Page } from '@playwright/test';

import { defined } from '../src/lib/defined';

import { addDraftOption, vote } from './helpers';

/** The key playwright.config.ts gives the test server. */
const STATS_KEY = defined(process.env.STATS_KEY, 'STATS_KEY (set in playwright.config.ts)');

async function createDecision(page: Page, title: string, options: string[]) {
  await page.goto('/new');
  await page.getByLabel('What are you deciding?').fill(title);
  for (const option of options) await addDraftOption(page, option);
  await page.getByRole('button', { name: 'Create and get the link' }).click();
  await expect(page).toHaveURL(/\/d\/[a-z0-9]{8}$/);
  return defined(new URL(page.url()).pathname.split('/')[2], 'the new decision’s slug');
}

test('the dashboard lists my decisions live, decides one, and shows nobody else', async ({
  browser,
}, testInfo) => {
  const baseURL = testInfo.project.use.baseURL as string;
  const hostContext = await browser.newContext({ ...devices['Pixel 7'], baseURL });
  await hostContext.grantPermissions(['clipboard-read', 'clipboard-write']);
  const host = await hostContext.newPage();

  const friday = await createDecision(host, 'Friday dinner', ['Sushi Zen', 'Pho Saigon']);
  const movie = await createDecision(host, 'Movie night', ['Arrival', 'Heat']);

  const sam = await (await browser.newContext({ ...devices['Pixel 7'], baseURL })).newPage();
  await vote(sam, `${baseURL}/d/${friday}`, {
    name: 'Sam',
    ratings: { 'Sushi Zen': 'Dislike', 'Pho Saigon': 'Like' },
  });

  // ── Both are listed, newest open first ────────────────────────────────────────
  await host.goto('/dashboard');
  const list = host.getByRole('list', { name: 'My decisions' });
  const cards = list.locator(':scope > li');
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(0)).toHaveAttribute('data-slug', movie);
  await expect(cards.nth(1)).toHaveAttribute('data-slug', friday);

  const fridayCard = list.getByRole('listitem', { name: 'Friday dinner', exact: true });
  const movieCard = list.getByRole('listitem', { name: 'Movie night', exact: true });
  await expect(fridayCard.getByTestId('status')).toHaveText('Open');
  await expect(fridayCard.getByTestId('voter-counts')).toHaveText('1 voted · 1 joined');
  await expect(fridayCard.getByRole('list', { name: 'Who voted on Friday dinner' })).toContainText(
    'Sam voted',
  );
  await expect(fridayCard).toContainText('Votes stay secret until you decide');
  await expect(movieCard).toContainText('No ballots yet');
  await expect(movieCard.getByRole('button', { name: 'Decide Movie night' })).toBeDisabled();

  // ── Live: a second ballot shows up without a reload (5 s polling) ─────────────
  const jo = await (await browser.newContext({ ...devices['Pixel 7'], baseURL })).newPage();
  await vote(jo, `${baseURL}/d/${friday}`, {
    name: 'Jo',
    ratings: { 'Sushi Zen': 'Like', 'Pho Saigon': 'Neutral on' },
  });
  await expect(fridayCard.getByTestId('voter-counts')).toHaveText('2 voted · 2 joined', {
    timeout: 12_000,
  });

  // ── Copy link ──────────────────────────────────────────────────────────────────
  await movieCard.getByRole('button', { name: 'Copy link to Movie night' }).click();
  await expect(movieCard.getByRole('button', { name: 'Copy link to Movie night' })).toHaveText(
    'Copied ✓',
  );
  expect(await host.evaluate(() => navigator.clipboard.readText())).toBe(`${baseURL}/d/${movie}`);

  // ── Decide from the dashboard, behind the same confirm dialog ──────────────────
  await fridayCard.getByRole('button', { name: 'Decide Friday dinner' }).click();
  const dialog = host.getByRole('alertdialog', { name: 'Lock it in?' });
  await expect(dialog).toContainText('Voting closes for everyone.');
  await dialog.getByRole('button', { name: 'Lock it in' }).click();
  await expect(fridayCard.getByTestId('status')).toHaveText('Decided');
  // Sushi got a 👎 from Sam, Pho none: Pho wins.
  await expect(fridayCard.getByTestId('winner')).toHaveText('Pho Saigon');
  await expect(
    fridayCard.getByRole('link', { name: 'View receipt for Friday dinner' }),
  ).toBeVisible();
  await expect(fridayCard.getByRole('button', { name: /^Decide/ })).toHaveCount(0);
  // The tally appears now that it's decided.
  await fridayCard.locator('summary', { hasText: 'Votes' }).click();
  const tally = fridayCard.getByRole('table', { name: 'Votes on Friday dinner' });
  await expect(tally.getByRole('row', { name: /Pho Saigon/ })).toContainText('1');
  // The other one is untouched, and still listed first (open first).
  await expect(movieCard.getByTestId('status')).toHaveText('Open');
  await expect(cards.nth(0)).toHaveAttribute('data-slug', movie);

  await host.reload();
  await expect(fridayCard.getByTestId('status')).toHaveText('Decided');
  await expect(cards.nth(0)).toHaveAttribute('data-slug', movie);

  // ── Another browser sees none of it ────────────────────────────────────────────
  const stranger = await (await browser.newContext({ ...devices['Pixel 7'], baseURL })).newPage();
  await stranger.goto('/dashboard');
  await expect(stranger.getByText('No decisions yet — start one')).toBeVisible();
  await expect(stranger.getByText('Friday dinner')).toHaveCount(0);
  // Not even the voters, who hold voter cookies for Friday dinner.
  await sam.goto('/dashboard');
  await expect(sam.getByText('No decisions yet — start one')).toBeVisible();

  await Promise.all(browser.contexts().map((context) => context.close()));
});

test('stats are behind the key, and npm run stats prints what the page shows', async ({
  page,
  request,
}, testInfo) => {
  const baseURL = testInfo.project.use.baseURL as string;
  expect(STATS_KEY).toBeTruthy();

  for (const query of ['', '?key=wrong-key-wrong-key']) {
    const response = await page.goto(`/dashboard/stats${query}`);
    expect(response?.status(), query).toBe(404);
  }
  expect((await request.get(`${baseURL}/api/stats`)).status()).toBe(403);

  await page.goto(`/dashboard/stats?key=${STATS_KEY}`);
  const tiles = page.getByRole('list', { name: 'Stats' }).locator(':scope > li');
  await expect(tiles).toHaveCount(6);
  const shown = await tiles.evaluateAll((items) =>
    items.map((item) => ({
      label: item.querySelector('p')?.textContent?.trim() ?? '',
      value: item.querySelector('[data-testid="stat-value"]')?.textContent?.trim() ?? '',
    })),
  );
  expect(shown.map((tile) => tile.label)).toEqual([
    'Created / decided',
    'Median voters',
    'Median decided in',
    'Receipt share rate',
    'Viral loop rate',
    'Nobody hates it',
  ]);
  await expect(page.getByRole('img', { name: /^Decisions created per day\./ })).toBeVisible();

  const script = spawnSync(
    path.join('node_modules', '.bin', 'tsx'),
    ['scripts/stats.ts', '--url', baseURL, '--key', STATS_KEY],
    { encoding: 'utf8', env: process.env, timeout: 60_000 },
  );
  expect(script.stderr).toBe('');
  expect(script.status).toBe(0);
  await testInfo.attach('npm run stats', { body: script.stdout, contentType: 'text/plain' });
  for (const { label, value } of shown) {
    const line = script.stdout.split('\n').find((text) => text.startsWith(`  ${label} `));
    // "  Label ......  value   detail": the value column is the same text the tile shows.
    const printed = defined(line, `the "${label}" line`)
      .slice(2 + label.length)
      .trim()
      .split(/\s{3,}/)[0];
    expect(printed, label).toBe(value);
  }
});
