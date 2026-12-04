/**
 * Seeds demo data (src/server/db/seed.ts) into DATABASE_URL.
 *
 *   npm run db:seed     on its own
 *   npm run db:reset    after wiping and re-migrating
 *
 * Re-running replaces the three demo decisions and leaves everything else alone.
 */
// @next/env is CommonJS without static named exports, so Node's ESM loader needs the default.
import nextEnv from '@next/env';

import { createDb } from '@/lib/db';
import { getEnv } from '@/lib/env';
import { SEED_HOST_TOKEN, seedDatabase } from '@/server/db/seed';

nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV !== 'production');

if (process.env.NODE_ENV === 'production' && !process.argv.includes('--force')) {
  console.error('Refusing to seed demo data with NODE_ENV=production (pass --force to override).');
  process.exit(1);
}

const handle = createDb(getEnv().DATABASE_URL);
try {
  await handle.connect();
  const summary = await seedDatabase(handle.db);
  console.info(`Seeded ${handle.target.label}:`);
  for (const decision of summary) {
    console.info(
      `  /d/${decision.slug}  ${decision.title.padEnd(20)} ${decision.status}, ` +
        `${decision.voters} voter${decision.voters === 1 ? '' : 's'}`,
    );
  }
  console.info(`  Host dashboard: /dashboard?host=${SEED_HOST_TOKEN}`);
} finally {
  await handle.close();
}
