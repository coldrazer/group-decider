#!/usr/bin/env node
/**
 * Thin launcher for `next dev` / `next start` / `next build`.
 *
 * Hosting runners often pass Vite-style flags (`--host 0.0.0.0`) that the Next
 * CLI rejects; Next spells it `--hostname`. This translates them and defaults to
 * listening on all interfaces so the app is reachable inside a container.
 * The port comes from --port, or from $PORT (Next reads it), or 3000.
 *
 * Before `start` on a Postgres server it runs `prisma migrate deploy`, so a deploy
 * always serves the schema it was built with. (Embedded databases migrate themselves
 * on first connection.)
 *
 * `build` gets a heap cap sized to the container's memory limit. Next type-checks the
 * project in the build process, which on a small shared container (2 GB, with a dev
 * server running) is otherwise killed by the kernel instead of garbage-collecting.
 *
 *   node scripts/next.mjs dev  [next dev flags]
 *   node scripts/next.mjs start [next start flags]
 *   node scripts/next.mjs build
 */
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';

const [command = 'dev', ...rest] = process.argv.slice(2);

const args = rest.map((arg) =>
  arg === '--host' ? '--hostname' : arg.replace(/^--host=/, '--hostname='),
);
const hasHostname = args.some((arg) => arg === '-H' || /^--hostname(=|$)/.test(arg));
if (command !== 'build' && !hasHostname) args.push('--hostname', '0.0.0.0');

const require = createRequire(import.meta.url);

if (command === 'start') migrateBeforeStart();

function migrateBeforeStart() {
  // Same env files `next start` will read, so both see one DATABASE_URL.
  require('@next/env').loadEnvConfig(process.cwd(), false);
  const url = process.env.DATABASE_URL?.trim() ?? '';
  if (!/^postgres(ql)?:\/\//i.test(url)) return;

  const prismaCli = path.join(
    path.dirname(require.resolve('prisma/package.json')),
    'build/index.js',
  );
  const result = spawnSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
    stdio: 'inherit',
    env: { ...process.env, PRISMA_HIDE_UPDATE_MESSAGE: '1' },
  });
  if (result.status !== 0) {
    // Start anyway: /api/health reports the database, and the boot check names what's pending.
    console.error('[group-decider] prisma migrate deploy failed; starting without it.');
  }
}

const nextBin = require.resolve('next/dist/bin/next');
const env = { ...process.env };
const memoryLimit = process.constrainedMemory?.() || 0;
if (command === 'build' && memoryLimit && !/max-old-space-size/.test(env.NODE_OPTIONS ?? '')) {
  const heapMb = Math.floor((memoryLimit / 2 ** 20) * 0.45);
  env.NODE_OPTIONS = `${env.NODE_OPTIONS ?? ''} --max-old-space-size=${heapMb}`.trim();
}

const child = spawn(process.execPath, [nextBin, command, ...args], { stdio: 'inherit', env });

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => child.kill(signal));
}
child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});
