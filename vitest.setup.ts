import { loadEnvConfig } from '@next/env';

// Load .env.test / .env.test.local the same way Next does, so TEST_DATABASE_URL
// can point the suite at the docker Postgres test database.
loadEnvConfig(process.cwd());
