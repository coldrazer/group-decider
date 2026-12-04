import { expect, type Locator, type Page } from '@playwright/test';

/**
 * `npm run test:e2e:ai` runs the same tests against a real model provider (Santai AI):
 * the AI text must actually land. The default run has AI off, so it is hermetic and the
 * template explanation and the category defaults are what's tested.
 */
export const AI_MODE = process.env.E2E_AI === '1';

export type Verb = 'Like' | 'Neutral on' | 'Dislike';

/** The sticky bar's live line: "3/4 rated", "Saving…", "You're in ✓". */
export const ballotStatus = (page: Page) =>
  page.getByRole('status').filter({ hasText: /rated|You’re in|Saving/ });

/** On /new: types an option into "Add an option", sets its price, and presses Enter. */
export async function addDraftOption(page: Page, name: string, price?: string) {
  await page.getByLabel('Add an option').fill(name);
  if (price) await page.getByLabel('Price for the new option').selectOption(price);
  await page.getByLabel('Add an option').press('Enter');
  await expect(
    page.getByRole('list', { name: 'Options', exact: true }).getByText(name),
  ).toBeVisible();
}

/** Fills in and sends a ballot the way a voter on a phone would. */
export async function vote(
  page: Page,
  link: string,
  who: {
    name: string;
    ratings: Record<string, Verb>;
    veto?: string;
    maxPrice?: string;
    dietary?: string;
    note?: string;
  },
) {
  await page.goto(link);
  await page.getByLabel('Your name').fill(who.name);
  for (const [option, verb] of Object.entries(who.ratings)) {
    await page.getByRole('button', { name: `${verb} ${option}`, exact: true }).click();
  }
  if (who.veto) await page.getByRole('button', { name: `Veto ${who.veto}`, exact: true }).click();
  if (who.maxPrice || who.dietary || who.note) {
    await page.getByText('My limits', { exact: true }).click();
    if (who.maxPrice) {
      await page.getByRole('button', { name: `Up to ${who.maxPrice}`, exact: true }).click();
    }
    if (who.dietary) {
      await page.getByRole('button', { name: who.dietary, exact: true }).click();
    }
    if (who.note) await page.getByLabel('Note for the host (optional)').fill(who.note);
  }
  await page.getByRole('button', { name: 'Submit my ballot', exact: true }).click();
  await expect(ballotStatus(page)).toContainText('You’re in ✓');
}

/** The voter's avatar in a "Who's voted" row: shows their name and the ✓. */
export const votedEntry = (page: Page, name: string) =>
  page.getByRole('listitem').filter({ hasText: `${name} has voted` });

/** Whether `locator` is the element that has keyboard focus. */
export const isFocused = (locator: Locator) =>
  locator.evaluate((element) => element === document.activeElement);

/**
 * Presses Tab (forwards) until `target` has focus, then returns. Fails if it isn't
 * reached within `max` presses: that element can't be reached by keyboard.
 */
export async function tabTo(page: Page, target: Locator, max = 120) {
  await expect(target).toBeVisible();
  for (let press = 0; press < max; press++) {
    if (await isFocused(target)) return;
    await page.keyboard.press('Tab');
  }
  if (await isFocused(target)) return;
  const label = await target.evaluate(
    (element) => element.getAttribute('aria-label') ?? element.textContent,
  );
  throw new Error(`Couldn't reach "${label}" with Tab in ${max} presses`);
}

/** The focused element shows a visible focus indicator (outline or ring). */
export async function expectFocusRing(page: Page) {
  const style = await page.evaluate(() => {
    const element = document.activeElement as HTMLElement | null;
    if (!element) return null;
    const css = getComputedStyle(element);
    return { outline: css.outlineStyle, width: css.outlineWidth, shadow: css.boxShadow };
  });
  if (!style) throw new Error('Nothing has keyboard focus');
  const visible =
    (style.outline !== 'none' && parseFloat(style.width) >= 2) || style.shadow !== 'none';
  expect(visible, `focus indicator: ${JSON.stringify(style)}`).toBe(true);
}
