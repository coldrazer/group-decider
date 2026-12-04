import { devices, expect, test, type Page } from '@playwright/test';

import { AI_MODE, addDraftOption, vote, votedEntry } from './helpers';

// Whatever the source (the model, or the category defaults with AI off), a voter who eats
// vegetarian and spends at most $ must never be offered any of these.
const BREAKS_LIMITS = /steak|bbq|barbecue|smokehouse|brisket|sushi|seafood|fish|oyster|lobster/i;

/** The names on the chips currently showing, from their accessible labels. */
async function chipNames(page: Page): Promise<string[]> {
  const labels = await page
    .getByRole('list', { name: 'Suggested options' })
    .getByRole('button')
    .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label') ?? ''));
  return labels.map((label) => label.replace(/^Add /, ''));
}

test('✨ Suggest on /new and on the host view: chips add options, and never break a limit', async ({
  browser,
}, testInfo) => {
  const baseURL = testInfo.project.use.baseURL as string;
  const hostContext = await browser.newContext({ ...devices['Pixel 7'], baseURL });
  const host = await hostContext.newPage();

  // ── /new: the button needs a title; a chip becomes an option pill ──────────────
  await host.goto('/new');
  const suggest = host.getByRole('button', { name: '✨ Suggest' });
  await expect(suggest).toBeDisabled();
  await expect(host.getByText('Add a title first.')).toBeVisible();
  await host.getByLabel('What are you deciding?').fill('Team lunch');
  await addDraftOption(host, 'Pho Saigon');
  await expect(suggest).toBeEnabled();
  await suggest.click();

  const draftChips = host.getByRole('list', { name: 'Suggested options' });
  await expect(draftChips.getByRole('button').first()).toBeVisible({ timeout: 30_000 });
  const [picked] = await chipNames(host);
  expect(picked).toBeTruthy();
  expect(await chipNames(host)).not.toContain('Pho Saigon'); // already typed: never offered
  await host.getByRole('button', { name: `Add ${picked}`, exact: true }).click();
  const pills = host.getByRole('list', { name: 'Options', exact: true });
  await expect(pills.getByRole('listitem')).toHaveCount(2);
  await expect(pills.getByRole('listitem').nth(1)).toContainText(picked as string);
  expect(await chipNames(host)).not.toContain(picked); // a picked chip leaves the list

  await addDraftOption(host, 'Dumpling house');
  await host.getByRole('button', { name: 'Create and get the link' }).click();
  await expect(host).toHaveURL(/\/d\/[a-z0-9]{8}$/);
  const link = `${baseURL}${new URL(host.url()).pathname}`;
  await expect(host.getByRole('button', { name: `Like ${picked}`, exact: true })).toBeVisible();

  // ── A voter sets limits: vegetarian, at most $ ────────────────────────────────
  const voterContext = await browser.newContext({ ...devices['Pixel 7'], baseURL });
  const voter = await voterContext.newPage();
  await vote(voter, link, {
    name: 'Maya',
    ratings: { 'Pho Saigon': 'Like' },
    maxPrice: '$',
    dietary: 'vegetarian',
  });
  await expect(votedEntry(host, 'Maya')).toBeVisible();

  // ── The host view: suggestions now respect Maya's limits ──────────────────────
  await host.getByRole('button', { name: '✨ Suggest' }).click();
  const hostChips = host.getByRole('list', { name: 'Suggested options' });
  await expect(hostChips.getByRole('button').first()).toBeVisible({ timeout: 30_000 });
  // The footnote says where the chips came from: the model with AI on, else the classics.
  await expect(host.getByText(AI_MODE ? /Ideas from AI/ : /Some classics/)).toBeVisible();
  const names = await chipNames(host);
  expect(names.length).toBeGreaterThan(0);
  for (const name of names) expect(name).not.toMatch(BREAKS_LIMITS);
  // Every chip shows its price, and none is above $.
  for (const chip of await hostChips.getByRole('button').all()) {
    const text = (await chip.textContent()) ?? '';
    expect(text).toMatch(/\$/);
    expect(text).not.toMatch(/\$\$/);
  }
  // Nothing already on the list comes back.
  for (const existing of ['Pho Saigon', picked, 'Dumpling house']) {
    expect(names).not.toContain(existing);
  }

  // Tapping a chip adds it, through the same endpoint as a typed option.
  const chosen = names[0] as string;
  await host.getByRole('button', { name: `Add ${chosen}`, exact: true }).click();
  await expect(host.getByRole('button', { name: `Like ${chosen}`, exact: true })).toBeVisible();
  expect(await chipNames(host)).not.toContain(chosen);

  await Promise.all([hostContext.close(), voterContext.close()]);
});
