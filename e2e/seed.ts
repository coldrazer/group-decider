import type { Browser, BrowserContext } from '@playwright/test';
import { devices } from '@playwright/test';

import { DemoClient } from '../scripts/lib/demo-client';
import { DEMO_DECISION, demoBallots } from '../scripts/lib/demo-election';

/**
 * Fast setup for the tests that aren't about creating or voting: the demo election
 * ("Friday dinner", five voters; Pho Saigon beats Sushi Zen) made over the JSON API, the
 * same way `npm run demo:seed` does it.
 */
export async function seedDemo(baseURL: string, { decide = false, voters = true } = {}) {
  const client = new DemoClient(baseURL);
  const { view, hostToken } = await client.create(DEMO_DECISION);
  if (voters) {
    const ids = Object.fromEntries(view.options.map((option) => [option.name, option.id]));
    for (const ballot of demoBallots(ids)) await client.ballot(view.slug, ballot);
  }
  if (decide) await client.decide(view.slug, hostToken);
  return { slug: view.slug, hostToken, link: `${baseURL}/d/${view.slug}` };
}

/** A phone-sized browser that is this decision's host (its host cookie set). */
export async function hostContext(
  browser: Browser,
  baseURL: string,
  seeded: { slug: string; hostToken: string },
  options: Parameters<Browser['newContext']>[0] = {},
): Promise<BrowserContext> {
  const context = await browser.newContext({ ...devices['Pixel 7'], baseURL, ...options });
  await context.addCookies([
    { name: `gd_host_${seeded.slug}`, value: seeded.hostToken, url: baseURL },
  ]);
  return context;
}
