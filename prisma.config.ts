import { loadEnvConfig } from '@next/env';
import { defineConfig } from 'prisma/config';

// Read the same .env files Next does (.env.development / .env.local / …), so the
// Prisma CLI and the app always agree on DATABASE_URL.
loadEnvConfig(process.cwd(), process.env.NODE_ENV !== 'production');

// The Prisma CLI (migrate, db seed, studio) only talks to a Postgres server. For an
// embedded DATABASE_URL (file:, memory:) leave the URL unset: `prisma generate` still
// works, and the npm db:* scripts handle embedded databases themselves (scripts/db.ts).
const url = process.env.DATABASE_URL?.trim();
const isPostgres = !!url && /^postgres(ql)?:\/\//i.test(url);

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: isPostgres ? { url } : {},
});
