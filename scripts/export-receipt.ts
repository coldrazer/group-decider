/**
 * npm run receipt:export -- --slug k7x2pqmz [--url http://localhost:3000] [--out file.png]
 *
 * Saves a decision's Fairness Receipt as a 1080×1350 PNG, using a headless Chromium
 * (Playwright) against the running app: it opens /d/<slug>/receipt, lays the card out at
 * its full export size and screenshots exactly that. The same card the page shows and
 * its Download PNG button produces. The visit isn't counted as a receipt view.
 *
 * Needs a Chromium for Playwright: `npx playwright install chromium` once per machine.
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { chromium } from '@playwright/test';

import { SLUG_PATTERN } from '@/contracts';

import { DemoError, baseUrlFrom, parseArgs } from './lib/demo-client';
import { pngSize } from './lib/png';

const SIZE = { width: 1080, height: 1350 };

async function main() {
  const args = parseArgs(process.argv.slice(2), { slug: 'value', url: 'value', out: 'value' });
  const slug = args.slug?.toLowerCase();
  if (!slug || !SLUG_PATTERN.test(slug)) {
    throw new DemoError('Pass the decision with --slug, e.g. --slug k7x2pqmz.');
  }
  const baseUrl = baseUrlFrom(args.url);
  const out = path.resolve(args.out ?? `receipt-${slug}.png`);

  const browser = await chromium.launch().catch((error: unknown) => {
    throw new DemoError(
      `Couldn't start Chromium (${String(error).split('\n')[0]}). Run: npx playwright install chromium`,
    );
  });
  try {
    const page = await browser.newPage({ viewport: SIZE, deviceScaleFactor: 1 });
    // An export isn't someone looking at the receipt: don't log receipt_viewed.
    await page.route('**/api/decisions/*/events', (route) => route.fulfill({ status: 204 }));

    const response = await page
      .goto(`${baseUrl}/d/${slug}/receipt`, { waitUntil: 'load' })
      .catch((error: unknown) => {
        throw new DemoError(
          `Couldn't open ${baseUrl}/d/${slug}/receipt (${String(error).split('\n')[0]}). Start the app (npm run dev) or pass --url.`,
        );
      });
    if (response?.status() === 404) throw new DemoError(`No decision ${slug} at ${baseUrl}.`);
    if (!response?.ok()) throw new DemoError(`${baseUrl} answered ${response?.status()}.`);

    const frame = page.locator('[data-receipt-frame]');
    if ((await frame.count()) === 0) {
      throw new DemoError(`${slug} has no receipt yet: it's printed when the host decides.`);
    }
    await page.evaluate(() => document.fonts.ready);
    // Lift the card out of the page and give it the full export size. It's sized from its
    // container's width (src/styles/receipt.css), so 1080px wide is exactly the PNG layout.
    await frame.evaluate((element, size) => {
      Object.assign((element as HTMLElement).style, {
        position: 'fixed',
        inset: '0',
        width: `${size.width}px`,
        height: `${size.height}px`,
        borderRadius: '0',
        boxShadow: 'none',
        zIndex: '2147483647',
      });
      window.scrollTo(0, 0);
      document.querySelectorAll('nextjs-portal').forEach((overlay) => overlay.remove()); // dev only
    }, SIZE);

    const png = await page.screenshot({ clip: { x: 0, y: 0, ...SIZE }, animations: 'disabled' });
    writeFileSync(out, png);
    const { width, height } = pngSize(png);
    console.log(`Saved ${out} (${width}×${height}, ${Math.round(png.length / 1024)} KB)`);
  } finally {
    await browser.close();
  }
}

main().catch((error: unknown) => {
  console.error(`✗ ${error instanceof DemoError ? error.message : error}`);
  process.exit(1);
});
