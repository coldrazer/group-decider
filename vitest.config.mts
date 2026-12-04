import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, 'src') },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
    setupFiles: ['./vitest.setup.ts'],
    // No test may reach a model (AI paths use a fake fetch), and one test run creates far
    // more decisions from one "address" than a person would; the rate-limit tests set the
    // scale back to 1 themselves.
    env: { AI_PROVIDER: 'off', RATE_LIMIT_SCALE: '1000' },
    // Each database test file boots its own embedded Postgres, a few hundred MB of
    // WebAssembly memory. One file at a time keeps the suite inside small CI runners
    // and containers (2 GB) at the cost of a few seconds.
    fileParallelism: false,
    // Booting an embedded Postgres takes a second or two on a cold start.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    // `npm run engine:test` holds the pure domain code (the fairness engine) to 100%.
    coverage: {
      provider: 'v8',
      include: ['src/domain/**/*.ts'],
      thresholds: { 100: true },
      reporter: ['text'],
    },
  },
});
