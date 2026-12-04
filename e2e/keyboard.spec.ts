import { devices, expect, test } from '@playwright/test';

import { ballotStatus, expectFocusRing, tabTo, votedEntry } from './helpers';

/**
 * The whole loop with a keyboard and nothing else: no clicks, no taps. Every control is
 * reached with Tab and worked with Enter, Space, the arrow keys or Escape, and the
 * focused control always shows a focus ring.
 */
test('the whole loop is completable by keyboard alone', async ({ browser }, testInfo) => {
  const baseURL = testInfo.project.use.baseURL as string;
  const keyboardContext = () =>
    browser.newContext({ ...devices['Pixel 7'], hasTouch: false, isMobile: false, baseURL });

  // ── The host builds the decision ─────────────────────────────────────────────
  const hostContext = await keyboardContext();
  const host = await hostContext.newPage();
  const press = (key: string) => host.keyboard.press(key);
  await host.goto('/new');

  const title = host.getByLabel('What are you deciding?');
  await tabTo(host, title);
  await expectFocusRing(host);
  await host.keyboard.type('Movie night');

  // Category: a radio group, so arrow keys move the choice.
  await tabTo(host, host.getByRole('radio', { name: 'Food' }));
  await press('ArrowRight');
  await expect(host.getByRole('radio', { name: 'Activity' })).toBeChecked();
  await expect(host.getByRole('radio', { name: 'Activity' })).toBeFocused();

  const draft = host.getByLabel('Add an option');
  await tabTo(host, draft);
  for (const name of ['Arrival', 'Paddington 2', 'Heat']) {
    await host.keyboard.type(name);
    await press('Enter'); // adds the pill and keeps focus in the field
    await expect(draft).toBeFocused();
  }
  const pills = host.getByRole('list', { name: 'Options', exact: true });
  await expect(pills.getByRole('listitem')).toHaveCount(3);

  // Price by keyboard: a native select.
  await tabTo(host, host.getByLabel('Price for Heat'));
  await press('ArrowDown');
  await expect(host.getByLabel('Price for Heat')).toHaveValue('1');

  // Remove → focus moves to Undo in the toast → Enter brings it back.
  await tabTo(host, host.getByRole('button', { name: 'Remove Heat' }));
  await expectFocusRing(host);
  await press('Enter');
  await expect(pills.getByRole('listitem')).toHaveCount(2);
  const undo = host.getByRole('button', { name: 'Undo' });
  await expect(undo).toBeFocused();
  await press('Enter');
  await expect(pills.getByText('Heat')).toBeVisible();
  await expect(draft).toBeFocused(); // focus goes back to the form, not the top of the page

  // The deadline is optional and folded away; a summary opens with Enter.
  const deadline = host.locator('summary', { hasText: 'Deadline' });
  await tabTo(host, deadline);
  await press('Enter');
  await expect(host.getByLabel('Deadline')).toBeVisible();
  await press('Enter');
  await expect(host.getByLabel('Deadline')).toBeHidden();

  await tabTo(host, host.getByRole('button', { name: 'Create and get the link' }));
  await expectFocusRing(host);
  await press('Enter');
  await expect(host).toHaveURL(/\/d\/[a-z0-9]{8}$/);
  const link = host.url();

  // The share panel works by keyboard too.
  await hostContext.grantPermissions(['clipboard-read', 'clipboard-write']);
  await tabTo(host, host.getByRole('button', { name: 'Copy link' }));
  await press('Enter');
  await expect(host.getByRole('button', { name: 'Copied ✓' })).toBeVisible();

  // ── A voter fills the ballot ─────────────────────────────────────────────────
  const voterContext = await keyboardContext();
  const voter = await voterContext.newPage();
  await voter.goto(link);
  await tabTo(voter, voter.getByLabel('Your name'));
  await voter.keyboard.type('Sam');

  const like = voter.getByRole('button', { name: 'Like Arrival', exact: true });
  await tabTo(voter, like);
  await expectFocusRing(voter);
  await voter.keyboard.press('Space');
  await expect(like).toHaveAttribute('aria-pressed', 'true');
  const neutral = voter.getByRole('button', { name: 'Neutral on Paddington 2', exact: true });
  await tabTo(voter, neutral);
  await voter.keyboard.press('Enter');
  await expect(neutral).toHaveAttribute('aria-pressed', 'true');
  const veto = voter.getByRole('button', { name: 'Veto Heat', exact: true });
  await tabTo(voter, veto);
  await voter.keyboard.press('Space');
  await expect(veto).toHaveAttribute('aria-pressed', 'true');
  await expect(ballotStatus(voter)).toContainText('2/3 rated');

  await tabTo(voter, voter.locator('summary', { hasText: 'My limits' }));
  await voter.keyboard.press('Enter');
  const budget = voter.getByRole('button', { name: 'Up to $$', exact: true });
  await tabTo(voter, budget);
  await voter.keyboard.press('Enter');
  await expect(budget).toHaveAttribute('aria-pressed', 'true');

  await tabTo(voter, voter.getByRole('button', { name: 'Submit my ballot' }));
  await expectFocusRing(voter);
  await voter.keyboard.press('Enter');
  await expect(ballotStatus(voter)).toContainText('You’re in ✓');

  // ── The host decides: confirm dialog by keyboard, Escape backs out ────────────
  await expect(votedEntry(host, 'Sam')).toBeVisible();
  const decide = host.getByRole('button', { name: 'Decide', exact: true });
  await expect(decide).toBeEnabled();
  await tabTo(host, decide);
  await expectFocusRing(host);
  await press('Enter');
  const dialog = host.getByRole('alertdialog', { name: 'Lock it in?' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Not yet' })).toBeFocused(); // the safe choice
  await press('Escape');
  await expect(dialog).toBeHidden();
  await expect(decide).toBeFocused(); // focus returns to what opened it
  await press('Enter');
  await expect(dialog).toBeVisible();
  const lock = dialog.getByRole('button', { name: 'Lock it in' });
  await tabTo(host, lock, 4); // Tab stays inside the open dialog
  await expectFocusRing(host);
  await press('Enter');
  await expect(host).toHaveURL(`${link}/result`);
  await expect(host.getByRole('heading', { name: 'Arrival', level: 2 })).toBeVisible();

  // ── The result: download the receipt, then start your own ─────────────────────
  const download = host.getByRole('button', { name: 'Download PNG' });
  await tabTo(host, download);
  const [file] = await Promise.all([host.waitForEvent('download'), press('Enter')]);
  expect(file.suggestedFilename()).toMatch(/\.png$/);

  const startOwn = host.getByRole('link', { name: 'Start your own decision' });
  await tabTo(host, startOwn);
  await expectFocusRing(host);
  await press('Enter');
  await expect(host).toHaveURL(/\/new\?from=[a-z0-9]{8}$/);

  // The skip link is the first stop on a page and jumps past the header.
  await host.reload();
  await press('Tab');
  const skip = host.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await press('Enter');
  await expect(host.locator('main')).toBeFocused();

  await Promise.all([hostContext.close(), voterContext.close()]);
});
