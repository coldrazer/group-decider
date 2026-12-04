import { readFileSync } from 'node:fs';

import { devices, expect, test, type BrowserContext, type Page } from '@playwright/test';

import { pngSize } from '../scripts/lib/png';
import { defined } from '../src/lib/defined';

import { AI_MODE, addDraftOption, ballotStatus, vote, votedEntry } from './helpers';

const OPTIONS = ['Sushi Zen', 'Pho Saigon', 'Taco Loco', 'Prime Steakhouse'];
// Tiers 1–4: $$, $, $, $$$$. Jordan's $$ limit rules out the steakhouse.
const PRICES = ['2', '1', '1', '4'];

/** A number on the dashboard's activity row for a decided decision ("Downloads 1"). */
const stat = (page: Page, label: string) =>
  page.getByText(label, { exact: true }).locator('xpath=following-sibling::dd');

test('host creates, two voters vote in separate browsers, host decides, the result and receipt survive a reload', async ({
  browser,
}, testInfo) => {
  const baseURL = testInfo.project.use.baseURL as string;
  const contexts: BrowserContext[] = [];
  const newPage = async () => {
    const context = await browser.newContext({ ...devices['Pixel 7'], baseURL });
    contexts.push(context);
    // No share sheet in this browser: Share falls back to copying the link (tested below).
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    });
    return { context, page: await context.newPage() };
  };

  // ── 1. The host creates "Friday dinner" ───────────────────────────────────────
  const { context: hostContext, page: host } = await newPage();
  await hostContext.grantPermissions(['clipboard-read', 'clipboard-write']);
  await host.goto('/new');
  await expect(host.getByText('Add 2+ options or tap ✨ Suggest')).toBeVisible(); // empty state
  await host.getByLabel('What are you deciding?').fill('Friday dinner');
  await expect(host.getByRole('radio', { name: 'Food' })).toBeChecked();
  await host.locator('label', { hasText: 'Activity' }).click();
  await expect(host.getByRole('radio', { name: 'Activity' })).toBeChecked();
  await host.locator('label', { hasText: 'Food' }).click();
  await host.getByLabel('Where & when (optional)').fill('Downtown, ~7pm');

  // One option isn't enough: refused in the form, before any request.
  await addDraftOption(host, 'Sushi Zen', '2');
  await host.getByRole('button', { name: 'Create and get the link' }).click();
  // (Next's own route announcer is an empty alert too, hence the filter.)
  await expect(host.getByRole('alert').filter({ hasText: 'Add at least 2 options' })).toBeVisible();

  for (const [index, option] of OPTIONS.entries()) {
    if (index > 0) await addDraftOption(host, option, PRICES[index]);
  }
  const options = host.getByRole('list', { name: 'Options', exact: true });
  await expect(options.getByRole('listitem')).toHaveCount(4);
  await expect(host.getByLabel('Price for Prime Steakhouse')).toHaveValue('4');
  // Duplicates are refused as you type them.
  await host.getByLabel('Add an option').fill('taco  loco');
  await host.getByLabel('Add an option').press('Enter');
  await expect(host.getByRole('alert').filter({ hasText: 'already on the list' })).toBeVisible();
  await host.getByLabel('Add an option').fill('');

  // Removing an option offers Undo.
  await addDraftOption(host, 'Burger Barn', '2');
  await host.getByRole('button', { name: 'Remove Burger Barn' }).click();
  await expect(options.getByText('Burger Barn')).toHaveCount(0);
  const undo = host.getByRole('region', { name: 'Notifications' });
  await expect(undo).toContainText('Removed Burger Barn');
  await undo.getByRole('button', { name: 'Undo' }).click();
  await expect(options.getByText('Burger Barn')).toBeVisible();
  await host.getByRole('button', { name: 'Remove Burger Barn' }).click();
  await expect(options.getByRole('listitem')).toHaveCount(4);

  await host.getByRole('button', { name: 'Create and get the link' }).click();
  await expect(host).toHaveURL(/\/d\/[a-z0-9]{8}$/);

  // ── 2. The share panel: link, message, Copy link ──────────────────────────────
  const link = `${baseURL}${new URL(host.url()).pathname}`;
  await expect(host.getByLabel('Decision link')).toHaveValue(link);
  await expect(host.getByText(`Help us pick: Friday dinner → ${link}`)).toBeVisible();
  await host.getByRole('button', { name: 'Copy link' }).click();
  await expect(host.getByRole('button', { name: 'Copied ✓' })).toBeVisible();
  expect(await host.evaluate(() => navigator.clipboard.readText())).toBe(link);

  await expect(host.getByRole('button', { name: 'Decide', exact: true })).toBeDisabled();
  await expect(host.getByText('Nobody yet. Share the link')).toBeVisible(); // empty voter list
  await expect(host.getByText('Downtown, ~7pm')).toBeVisible();

  // ── 3. Two voters, two separate browsers (no shared cookies) ──────────────────
  const { page: alex } = await newPage();
  await vote(alex, link, {
    name: 'Alex',
    ratings: {
      'Sushi Zen': 'Like',
      'Pho Saigon': 'Neutral on',
      'Taco Loco': 'Like',
      'Prime Steakhouse': 'Like',
    },
    veto: 'Prime Steakhouse',
  });
  // A voter has no host controls, and sees the waiting screen with themselves in it.
  await expect(alex.getByRole('button', { name: 'Decide', exact: true })).toHaveCount(0);
  await expect(alex.getByText('Share the link')).toHaveCount(0);
  await expect(alex.getByRole('heading', { name: /Waiting for the host/ })).toBeVisible();
  await expect(votedEntry(alex, 'Alex')).toBeVisible();

  // The host's page polls: Alex pops in with a ✓ without a reload, and Decide unlocks.
  await expect(votedEntry(host, 'Alex')).toBeVisible();
  await expect(host.getByRole('button', { name: 'Decide', exact: true })).toBeEnabled();

  const { page: jordan } = await newPage();
  await jordan.goto(link);
  // The sticky bar counts as you go.
  await jordan.getByRole('button', { name: 'Dislike Sushi Zen', exact: true }).click();
  await expect(ballotStatus(jordan)).toContainText('1/4 rated');
  await vote(jordan, link, {
    name: 'Jordan',
    ratings: {
      'Sushi Zen': 'Dislike',
      'Pho Saigon': 'Like',
      'Taco Loco': 'Dislike',
      'Prime Steakhouse': 'Neutral on',
    },
    maxPrice: '$$',
  });
  await expect(votedEntry(host, 'Jordan')).toBeVisible();
  await expect(host.getByRole('heading', { name: 'Who’s voted (2)' })).toBeVisible();

  // ── 4. Coming back: the ballot is prefilled from the cookie, and can be changed ─
  await alex.reload();
  await expect(alex.getByLabel('Your name')).toHaveValue('Alex');
  await expect(alex.getByRole('button', { name: 'Like Sushi Zen', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const vetoButton = alex.getByRole('button', { name: 'Veto Prime Steakhouse' });
  await expect(vetoButton).toHaveAttribute('aria-pressed', 'true');
  await expect(alex.locator('li[data-vetoed]')).toContainText('Prime Steakhouse'); // red card
  await expect(ballotStatus(alex)).toContainText('You’re in ✓');

  // Once in, a tap on a card saves at once (optimistic), and survives a reload.
  const dislikeTaco = alex.getByRole('button', { name: 'Dislike Taco Loco', exact: true });
  await dislikeTaco.click();
  await expect(dislikeTaco).toHaveAttribute('aria-pressed', 'true');
  await expect(ballotStatus(alex)).toContainText('You’re in ✓');
  await alex.reload();
  await expect(dislikeTaco).toHaveAttribute('aria-pressed', 'true');
  await alex.getByRole('button', { name: 'Like Taco Loco', exact: true }).click(); // back again
  await expect(ballotStatus(alex)).toContainText('You’re in ✓');

  await jordan.reload();
  // Limits were set, so the panel comes back open: prefilled, not hidden.
  await expect(jordan.locator('details', { hasText: 'My limits' })).toHaveJSProperty('open', true);
  await jordan.getByLabel('Note for the host (optional)').fill('Allergic to peanuts');
  await expect(ballotStatus(jordan)).toContainText('Unsaved changes');
  await jordan.getByRole('button', { name: 'Update my ballot', exact: true }).click();
  await expect(ballotStatus(jordan)).toContainText('You’re in ✓');
  await jordan.reload();
  await expect(jordan.getByLabel('Note for the host (optional)')).toHaveValue(
    'Allergic to peanuts',
  );
  await expect(jordan.getByRole('button', { name: 'Up to $$', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // Changing a ballot didn't add a voter.
  await expect(host.getByRole('heading', { name: 'Who’s voted (2)' })).toBeVisible();

  // ── 5. The host decides, after confirming ────────────────────────────────────
  await host.getByRole('button', { name: 'Decide', exact: true }).click();
  const confirm = host.getByRole('alertdialog', { name: 'Lock it in?' });
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText('Voting closes for everyone.');
  await confirm.getByRole('button', { name: 'Not yet' }).click();
  await expect(confirm).toBeHidden();
  await expect(host).toHaveURL(link); // nothing happened
  await host.getByRole('button', { name: 'Decide', exact: true }).click();
  await confirm.getByRole('button', { name: 'Lock it in' }).click();
  await expect(host).toHaveURL(`${link}/result`);

  const expectResult = async (page: Page) => {
    const winner = page.getByRole('region', { name: 'Pho Saigon' });
    await expect(page.getByRole('heading', { name: 'Pho Saigon', level: 2 })).toBeVisible();
    await expect(winner).toContainText('Nobody hates it 💚');
    await expect(page.getByText('Runner-up: Sushi Zen')).toBeVisible();
    await expect(page.getByText('Decision: Pho Saigon.')).toBeVisible();
    const ruledOut = page.getByRole('region', { name: 'Ruled out' });
    await expect(ruledOut).toContainText('Prime Steakhouse');
    await expect(ruledOut).toContainText('Vetoed by Alex');
    await expect(ruledOut).toContainText("Over Jordan's budget");
    const gaveGround = page.getByRole('region', { name: 'Who gave ground' });
    await expect(gaveGround).toContainText('Alex');
    await expect(gaveGround).toContainText('would have preferred Sushi Zen');
    const receipt = page.getByRole('region', { name: 'Fairness Receipt' });
    await expect(receipt).toContainText('2 people voted');
    await expect(receipt).toContainText('MVP compromiser: Alex');
    await expect(receipt).toContainText(/Decided in \d+ (sec|min)/);
    await expect(page.getByRole('link', { name: 'Start your own decision' })).toBeVisible();
  };
  await expectResult(host);

  // The template is what Decide returns. With a real provider the AI text lands within
  // seconds, picked up by the result page's own polling (no reload); with AI off it never does.
  const explanation = host.getByTestId('explanation');
  if (AI_MODE) {
    await expect(explanation).toHaveAttribute('data-explanation-source', 'agent', {
      timeout: 20_000,
    });
    await expect(host.getByText('Written by AI')).toBeVisible();
    await expect(explanation).toContainText('Alex'); // the verdict thanks the top compromiser
  } else {
    await expect(explanation).toHaveAttribute('data-explanation-source', 'template');
    await expect(host.getByText('Written from a template')).toBeVisible();
  }
  const source = await explanation.getAttribute('data-explanation-source');
  await expectResult(host); // the winner and the ledger are the same either way

  // ── 6. Reloading keeps it, for the host and for everyone else ─────────────────
  await host.reload();
  await expectResult(host);
  await expect(host.getByTestId('explanation')).toHaveAttribute(
    'data-explanation-source',
    defined(source, 'the explanation source'),
  );
  await alex.goto(`${link}/result`);
  await expectResult(alex);
  await alex.goto(link);
  await expect(alex.getByRole('heading', { name: 'This one’s decided' })).toBeVisible();
  await expect(alex.getByRole('button', { name: 'Submit my ballot' })).toHaveCount(0);

  // ── 7. The receipt: Download PNG and Share (copy) ─────────────────────────────
  await host.goto(`${link}/receipt`);
  const card = host.getByRole('article', { name: 'Fairness receipt' });
  await expect(card).toContainText('Friday dinner');
  await expect(card).toContainText('Pho Saigon');
  await expect(card).toContainText('Nobody hates it 💚');
  await expect(card).toContainText(`Start yours → ${new URL(baseURL).host}`);
  const [download] = await Promise.all([
    host.waitForEvent('download'),
    host.getByRole('button', { name: 'Download PNG' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^fairness-receipt-[a-z0-9]{8}\.png$/);
  expect(pngSize(readFileSync(await download.path()))).toEqual({ width: 1080, height: 1350 });
  await host.getByRole('button', { name: 'Copy link' }).click();
  await expect(host.getByRole('button', { name: 'Copied ✓' })).toBeVisible();
  expect(await host.evaluate(() => navigator.clipboard.readText())).toBe(`${link}/receipt`);

  // ── 8. Start your own: logs the click and opens /new ─────────────────────────
  await host.getByRole('link', { name: 'Start your own decision' }).click();
  await expect(host).toHaveURL(/\/new\?from=[a-z0-9]{8}$/);
  await expect(host.getByRole('heading', { name: 'Start a decision' })).toBeVisible();

  // The host's dashboard counts it all.
  await expect(async () => {
    await host.goto('/dashboard');
    await expect(stat(host, 'Started their own')).toHaveText('1', { timeout: 1000 });
    await expect(stat(host, 'Downloads')).toHaveText('1', { timeout: 1000 });
    await expect(stat(host, 'Shares')).toHaveText('1', { timeout: 1000 });
    expect(Number(await stat(host, 'Receipt views').textContent())).toBeGreaterThanOrEqual(1);
  }).toPass({ timeout: 15_000 });

  await Promise.all(contexts.map((context) => context.close()));
});
