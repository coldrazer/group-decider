import { devices, expect, test } from '@playwright/test';

import { vote, votedEntry } from './helpers';

/**
 * A hand-typed option whose name says nothing ("Bob's") is ruled out for a vegetarian
 * only when the host tags it. Name hints can't see this one; the picker has to.
 */
test('a vegetarian rules out a tagged steakhouse, on /new and on Add option', async ({
  browser,
}, testInfo) => {
  const baseURL = testInfo.project.use.baseURL as string;
  const hostContext = await browser.newContext({ ...devices['Pixel 7'], baseURL });
  const host = await hostContext.newPage();

  await host.goto('/new');
  await host.getByLabel('What are you deciding?').fill('Friday dinner');

  const draftTags = host.getByRole('group', { name: 'Tags for the new option' });
  await host.getByLabel('Add an option').fill("Bob's");
  await draftTags.getByRole('checkbox', { name: 'Steakhouse', exact: true }).check();
  await host.getByLabel('Add an option').press('Enter');

  const pills = host.getByRole('list', { name: 'Options', exact: true });
  await expect(pills.getByRole('listitem').filter({ hasText: "Bob's" })).toContainText(
    'Steakhouse',
  );

  await host.getByLabel('Add an option').fill('Pho');
  await host.getByLabel('Add an option').press('Enter');
  await host.getByRole('button', { name: 'Create and get the link' }).click();
  await expect(host).toHaveURL(/\/d\/[a-z0-9]{8}$/);
  const link = `${baseURL}${new URL(host.url()).pathname}`;

  // The tag survived the save: the ballot says so, not just the form.
  await expect(
    host.getByRole('list', { name: 'Options' }).getByRole('listitem').filter({ hasText: "Bob's" }),
  ).toContainText('Steakhouse');

  // Add option, same picker: a name that doesn't say "bbq".
  const addTags = host.getByRole('group', { name: 'Tags for the new option' });
  await host.getByLabel('Add an option').fill('Corner Grill');
  await addTags.getByRole('checkbox', { name: 'BBQ', exact: true }).check();
  await host.getByRole('button', { name: 'Add option', exact: true }).click();
  await expect(host.getByRole('button', { name: 'Like Corner Grill', exact: true })).toBeVisible();

  const voterContext = await browser.newContext({ ...devices['Pixel 7'], baseURL });
  const voter = await voterContext.newPage();
  await vote(voter, link, {
    name: 'Maya',
    ratings: { "Bob's": 'Like', Pho: 'Like', 'Corner Grill': 'Like' },
    dietary: 'vegetarian',
  });
  await expect(votedEntry(host, 'Maya')).toBeVisible();

  await host.getByRole('button', { name: 'Decide', exact: true }).click();
  await host.getByRole('button', { name: 'Lock it in' }).click();
  await expect(host).toHaveURL(/\/result$/);

  await expect(host.getByRole('heading', { name: 'Pho', level: 2 })).toBeVisible();
  const ruledOut = host.getByRole('region', { name: 'Ruled out' });
  await expect(ruledOut).toContainText("Bob's");
  await expect(ruledOut).toContainText('Corner Grill');
  await expect(ruledOut.getByText('No vegetarian options for Maya')).toHaveCount(2);

  await Promise.all([hostContext.close(), voterContext.close()]);
});
