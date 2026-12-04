import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { hostContext, seedDemo } from './seed';

/**
 * Every screen at a phone (375), a tablet (768) and a laptop (1440): nothing spills
 * sideways, every tap target is at least 44×44, and axe finds no WCAG 2.1 A/AA problems
 * (contrast included) in the light or the dark scheme.
 */

const WIDTHS = [375, 768, 1440] as const;

/** Visible interactive elements smaller than 44×44 (inline links in running text are exempt). */
function smallTargets(page: Page) {
  return page.evaluate(() => {
    const selector =
      'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [tabindex]:not([tabindex="-1"])';
    return [...document.querySelectorAll<HTMLElement>(selector)]
      .filter((element) => {
        const box = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        if (box.width <= 1 || box.height <= 1) return false; // sr-only (radios: their label is the target)
        if (style.visibility === 'hidden' || element.closest('[aria-hidden="true"]')) return false;
        if (element.tagName === 'A' && style.display === 'inline' && element.closest('p')) {
          return false; // a link inside a sentence (WCAG 2.5.8 exception)
        }
        return box.width < 44 || box.height < 43.5;
      })
      .map((element) => {
        const box = element.getBoundingClientRect();
        const name = element.getAttribute('aria-label') ?? element.textContent?.trim() ?? '';
        return `${element.tagName.toLowerCase()} "${name.slice(0, 40)}" ${Math.round(box.width)}×${Math.round(box.height)}`;
      });
  });
}

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test.describe('layout and accessibility', () => {
  let screens: { name: string; path: string; host: boolean }[];
  let seeded: {
    open: Awaited<ReturnType<typeof seedDemo>>;
    decided: Awaited<ReturnType<typeof seedDemo>>;
  };

  test.beforeAll(async ({}, testInfo) => {
    const baseURL = testInfo.project.use.baseURL as string;
    const open = await seedDemo(baseURL);
    const decided = await seedDemo(baseURL, { decide: true });
    seeded = { open, decided };
    screens = [
      { name: 'home', path: '/', host: false },
      { name: 'new', path: '/new', host: false },
      { name: 'ballot (voter)', path: `/d/${open.slug}`, host: false },
      { name: 'ballot (host)', path: `/d/${open.slug}`, host: true },
      { name: 'decided ballot', path: `/d/${decided.slug}`, host: false },
      { name: 'result', path: `/d/${decided.slug}/result`, host: false },
      { name: 'receipt', path: `/d/${decided.slug}/receipt`, host: false },
      { name: 'dashboard', path: '/dashboard', host: true },
      { name: 'stats', path: `/dashboard/stats?key=${process.env.STATS_KEY}`, host: false },
      { name: 'not found', path: '/d/zzzzzzzz', host: false },
    ];
  });

  for (const width of WIDTHS) {
    test(`${width}px: no sideways scroll, 44px targets`, async ({ browser }, testInfo) => {
      const baseURL = testInfo.project.use.baseURL as string;
      const options = {
        viewport: { width, height: 900 },
        isMobile: width < 768,
        hasTouch: width < 1024,
        reducedMotion: 'reduce' as const,
      };
      const voter = await browser.newContext({ baseURL, ...options });
      const host = await hostContext(browser, baseURL, seeded.open, options);
      await host.addCookies([
        { name: `gd_host_${seeded.decided.slug}`, value: seeded.decided.hostToken, url: baseURL },
      ]);
      const pages = { voter: await voter.newPage(), host: await host.newPage() };

      const problems: string[] = [];
      for (const screen of screens) {
        const page = screen.host ? pages.host : pages.voter;
        await page.goto(screen.path);
        await page.waitForLoadState('networkidle');
        const spill = await overflow(page);
        if (spill > 0) problems.push(`${screen.name}: ${spill}px wider than the screen`);
        for (const target of await smallTargets(page)) problems.push(`${screen.name}: ${target}`);
        if (width === 375) {
          await page.screenshot({
            path: testInfo.outputPath(`${screen.name}-${width}.png`),
            fullPage: true,
          });
        }
      }
      expect(problems).toEqual([]);
      await Promise.all([voter.close(), host.close()]);
    });
  }

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`axe: no WCAG 2.1 AA violations, ${colorScheme}`, async ({ browser }, testInfo) => {
      const baseURL = testInfo.project.use.baseURL as string;
      const options = {
        viewport: { width: 375, height: 800 },
        colorScheme,
        reducedMotion: 'reduce' as const,
      };
      const host = await hostContext(browser, baseURL, seeded.open, options);
      const voter = await browser.newContext({ baseURL, ...options });

      const found: string[] = [];
      for (const screen of screens) {
        const page = await (screen.host ? host : voter).newPage();
        await page.goto(screen.path);
        await page.waitForLoadState('networkidle');
        const { violations } = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
          .analyze();
        for (const violation of violations) {
          for (const node of violation.nodes) {
            found.push(
              `${screen.name}: ${violation.id}: ${node.target.join(' ')} ${node.failureSummary?.split('\n')[1] ?? ''}`,
            );
          }
        }
        await page.close();
      }
      expect(found).toEqual([]);
      await Promise.all([host.close(), voter.close()]);
    });
  }
});
