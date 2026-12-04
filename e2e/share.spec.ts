import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test, type APIRequestContext } from '@playwright/test';

import { pngSize } from '../scripts/lib/png';
import { defined } from '../src/lib/defined';

import { seedDemo } from './seed';

/** The <meta> tags a chat app or social site reads from a pasted link. */
async function previewTags(request: APIRequestContext, url: string) {
  const response = await request.get(url, {
    headers: {
      'user-agent': 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
    },
  });
  expect(response.status(), url).toBe(200);
  const html = await response.text();
  const tag = (attribute: 'property' | 'name', key: string) => {
    const match = html.match(new RegExp(`<meta ${attribute}="${key}" content="([^"]*)"`));
    return match?.[1]?.replaceAll('&amp;', '&').replaceAll('&#x27;', "'") ?? null;
  };
  return {
    title: tag('property', 'og:title'),
    description: tag('property', 'og:description'),
    image: tag('property', 'og:image'),
    imageWidth: tag('property', 'og:image:width'),
    twitterCard: tag('name', 'twitter:card'),
  };
}

test('pasted links preview the winner, with a 1200×630 image', async ({ request }, testInfo) => {
  const baseURL = testInfo.project.use.baseURL as string;
  const decided = await seedDemo(baseURL, { decide: true });

  for (const path of [
    `/d/${decided.slug}/result`,
    `/d/${decided.slug}/receipt`,
    `/d/${decided.slug}`,
  ]) {
    const tags = await previewTags(request, `${baseURL}${path}`);
    expect(tags.title, path).toBe('🏆 Pho Saigon won Friday dinner');
    expect(tags.description, path).toMatch(
      /^Nobody hates it 💚 · 5 people · decided in \d+ (sec|min)/,
    );
    expect(tags.twitterCard, path).toBe('summary_large_image');
    expect(tags.imageWidth, path).toBe('1200');
    // Absolute (chat apps need that), on this app's own origin.
    expect(tags.image, path).toMatch(new RegExp(`^${baseURL}${path}/opengraph-image`));

    const image = await request.get(defined(tags.image, 'og:image'));
    expect(image.status()).toBe(200);
    expect(image.headers()['content-type']).toBe('image/png');
    expect(pngSize(await image.body())).toEqual({ width: 1200, height: 630 });
    await testInfo.attach(`preview ${path}`, {
      body: await image.body(),
      contentType: 'image/png',
    });
  }

  // While voting is open, the same link previews the invitation.
  const open = await seedDemo(baseURL);
  const tags = await previewTags(request, `${baseURL}/d/${open.slug}`);
  expect(tags.title).toBe('Help us pick: Friday dinner');
  const image = await request.get(defined(tags.image, 'og:image'));
  expect(pngSize(await image.body())).toEqual({ width: 1200, height: 630 });
});

test('npm run receipt:export saves a clean 1080×1350 PNG, and refuses what it should', async ({
  request,
}, testInfo) => {
  const baseURL = testInfo.project.use.baseURL as string;
  const decided = await seedDemo(baseURL, { decide: true });
  const out = testInfo.outputPath('receipt.png');
  const run = (...args: string[]) =>
    spawnSync(
      path.join('node_modules', '.bin', 'tsx'),
      ['scripts/export-receipt.ts', ...args, '--url', baseURL],
      {
        encoding: 'utf8',
        env: process.env,
        timeout: 60_000,
      },
    );

  const ok = run('--slug', decided.slug, '--out', out);
  expect(ok.stderr).toBe('');
  expect(ok.status).toBe(0);
  expect(ok.stdout).toContain('(1080×1350,');
  const png = readFileSync(out);
  expect(pngSize(png)).toEqual({ width: 1080, height: 1350 });
  expect(png.length).toBeGreaterThan(30_000); // drawn, not blank
  await testInfo.attach('exported receipt', { path: out, contentType: 'image/png' });

  // An export isn't a view: the host's dashboard still shows no receipt views.
  const dashboard = await request.get(`${baseURL}/dashboard?host=${decided.hostToken}`);
  expect(await dashboard.text()).toMatch(/Receipt views<\/dt><dd[^>]*>0<\/dd>/);

  const open = await seedDemo(baseURL);
  const notYet = run('--slug', open.slug, '--out', testInfo.outputPath('none.png'));
  expect(notYet.status).toBe(1);
  expect(notYet.stderr).toContain('has no receipt yet');
  const missing = run('--slug', 'zzzzzzzz', '--out', testInfo.outputPath('none.png'));
  expect(missing.status).toBe(1);
  expect(missing.stderr).toContain('No decision zzzzzzzz');
});
