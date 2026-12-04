/**
 * The server `npm run test:e2e` drives: a production build on a brand-new embedded
 * database. Playwright starts this (playwright.config.ts) and stops it when the run ends.
 *
 * Every run starts from a cold database: data/e2e is deleted first, so the test proves
 * the app works from nothing (migrations apply on first connection), not from leftovers.
 */
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { rmSync } from 'node:fs';

const port = process.env.E2E_PORT ?? '4173';

rmSync('data/e2e', { recursive: true, force: true });

const env = {
  ...process.env,
  DATABASE_URL: 'file:./data/e2e',
  // A throwaway secret per run; production refuses the committed placeholder peppers.
  TOKEN_PEPPER: randomBytes(32).toString('base64'),
  // `npm run test:e2e` is hermetic: AI off, so the template explanation and the category
  // defaults are what's tested. `npm run test:e2e:ai` (E2E_AI=1) uses the real provider the
  // environment configures (Santai AI's broker on the platform), and the AI text must land.
  AI_PROVIDER: process.env.E2E_AI === '1' ? 'santai' : 'off',
  // Lets the tests force a screen's loading and error states with a cookie
  // (src/server/faults.ts). Only ever set here, for this throwaway test server.
  E2E_FAULTS: '1',
  // Every browser in a test run is one address, and the run makes dozens of decisions;
  // the limits themselves are tested in src/server/security.test.ts.
  RATE_LIMIT_SCALE: '100',
};

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const build = spawnSync(npm, ['run', 'build'], { stdio: 'inherit', env });
if (build.status !== 0) process.exit(build.status ?? 1);

const server = spawn(process.execPath, ['scripts/next.mjs', 'start', '--port', port], {
  stdio: 'inherit',
  env,
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal));
server.on('exit', (code) => process.exit(code ?? 0));
