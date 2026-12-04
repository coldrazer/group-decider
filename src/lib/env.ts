import { z } from 'zod';

import { PROVIDER_NAMES } from '@/lib/ai/provider';
import { resolveDatabaseTarget } from '@/server/db/config';

/**
 * Every setting the server reads from the environment, validated in one place.
 * The server checks this at boot (src/instrumentation.ts) and refuses to start
 * with a readable list of what's wrong, instead of failing later on a request.
 */

// Shells and .env files often leave a variable defined but empty; treat that as unset.
const blankToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const HINTS: Record<string, string> = {
  DATABASE_URL:
    'Set it to a Postgres URL (postgres://user:pass@localhost:5432/group_decider) ' +
    'or an embedded data directory (file:./data/pglite).',
  APP_URL: 'Set it to the public origin of the app, e.g. https://decide.example.com.',
  TOKEN_PEPPER:
    'Set it to a long random secret, e.g. the output of `openssl rand -base64 32`. ' +
    'Changing it later signs every host and voter out.',
};

// The dev/test default peppers (LOCAL_DEFAULTS) and the .env.example placeholder are public.
const PLACEHOLDER_PEPPER = /not-a-secret|replace-me/i;

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    DATABASE_URL: z.preprocess(
      blankToUndefined,
      z
        .string({
          error: (issue) => (issue.input === undefined ? 'is missing' : 'must be a string'),
        })
        .trim()
        .superRefine((value, ctx) => {
          try {
            resolveDatabaseTarget(value);
          } catch (error) {
            ctx.addIssue({ code: 'custom', message: (error as Error).message });
          }
        }),
    ),
    // Mixed into every stored token hash (src/lib/tokens.ts), so a leaked database alone
    // can't be used to check guessed tokens. A secret: never commit a production value.
    TOKEN_PEPPER: z.preprocess(
      blankToUndefined,
      z
        .string({
          error: (issue) => (issue.input === undefined ? 'is missing' : 'must be a string'),
        })
        .min(32, 'is too short (use at least 32 characters)'),
    ),
    // Optional: share links fall back to the request's own origin when unset.
    APP_URL: z.preprocess(
      blankToUndefined,
      z.url({ protocol: /^https?$/, error: 'must be an http(s) URL' }).optional(),
    ),
    // Which model provider the AI layer uses (src/lib/ai). Unset: Santai AI when the
    // platform provides it, otherwise off. Credentials are read by the adapter itself.
    AI_PROVIDER: z.preprocess(
      (value) => (typeof value === 'string' ? blankToUndefined(value.trim().toLowerCase()) : value),
      z.enum(PROVIDER_NAMES, { error: `must be one of ${PROVIDER_NAMES.join(', ')}` }).optional(),
    ),
    // Bearer secret for POST /api/auto-decide. Unset: the endpoint is disabled.
    AUTO_DECIDE_SECRET: z.preprocess(
      blankToUndefined,
      z.string().min(24, 'is too short (use at least 24 characters)').optional(),
    ),
    // How many proxies sit in front of the app and append to X-Forwarded-For. The rate
    // limits trust only the address the nearest of them added (src/server/rate-limit.ts).
    // 0: don't trust the header at all (an app exposed directly).
    TRUST_PROXY_HOPS: z.preprocess(
      blankToUndefined,
      z.coerce.number().int().min(0).max(5).default(1),
    ),
    // Multiplies every rate limit. Production: 1. The E2E server sets it high, because one
    // test run makes dozens of decisions from one address.
    RATE_LIMIT_SCALE: z.preprocess(
      blankToUndefined,
      z.coerce.number().int().min(1).max(1000).default(1),
    ),
    // The AI cost guard (src/server/ai-usage.ts): model calls allowed per UTC day across the
    // whole app, and the prices the daily spend estimate uses (USD per million tokens).
    AI_DAILY_CALL_LIMIT: z.preprocess(
      blankToUndefined,
      z.coerce.number().int().min(0).default(1000),
    ),
    AI_PRICE_INPUT_PER_MTOK: z.preprocess(blankToUndefined, z.coerce.number().min(0).default(3)),
    AI_PRICE_OUTPUT_PER_MTOK: z.preprocess(blankToUndefined, z.coerce.number().min(0).default(15)),
    // Key for the global stats (/dashboard/stats?key=…, GET /api/stats). Unset: no stats page.
    STATS_KEY: z.preprocess(
      blankToUndefined,
      z.string().min(16, 'is too short (use at least 16 characters)').optional(),
    ),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && PLACEHOLDER_PEPPER.test(env.TOKEN_PEPPER)) {
      ctx.addIssue({
        code: 'custom',
        path: ['TOKEN_PEPPER'],
        message: 'is a public placeholder, not a secret',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export class EnvError extends Error {
  constructor(readonly problems: string[]) {
    super(formatProblems(problems));
    this.name = 'EnvError';
  }
}

function formatProblems(problems: string[]): string {
  return [
    "Group Decider can't start: the environment is misconfigured.",
    '',
    ...problems.map((problem) => `  • ${problem}`),
    '',
    'Copy .env.example to .env.local and fill it in (README → Configuration).',
  ].join('\n');
}

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (result.success) return result.data;

  const problems = result.error.issues.map((issue) => {
    const name = issue.path.join('.') || 'environment';
    const hint = HINTS[name];
    return `${name} ${issue.message}.${hint ? ` ${hint}` : ''}`;
  });
  throw new EnvError(problems);
}

/**
 * Public, non-secret defaults, so a fresh clone runs with zero setup. They live here, not in
 * committed .env files: .env* is git-ignored (it's where secrets go), and dotfiles don't
 * reliably survive every copy of a project. Production gets a database location but never
 * a pepper: a deploy must set its own secret. The dev and test peppers are public on
 * purpose, and production refuses them (above).
 */
export const LOCAL_DEFAULTS: Record<Env['NODE_ENV'], Partial<Record<string, string>>> = {
  development: {
    DATABASE_URL: 'file:./data/pglite-dev',
    TOKEN_PEPPER: 'dev-only-pepper-not-a-secret-do-not-use-in-production',
  },
  test: {
    DATABASE_URL: 'memory:',
    TOKEN_PEPPER: 'test-only-pepper-not-a-secret-used-by-vitest',
  },
  production: { DATABASE_URL: 'file:./data/pglite' },
};

/**
 * The environment with LOCAL_DEFAULTS filled in for settings that are absent. A setting
 * that is present but blank stays blank, so it's still reported as missing.
 */
export function withLocalDefaults(
  source: Record<string, string | undefined>,
): Record<string, string | undefined> {
  const mode =
    source.NODE_ENV === 'production' || source.NODE_ENV === 'test'
      ? source.NODE_ENV
      : 'development';
  const filled = { ...source };
  for (const [name, value] of Object.entries(LOCAL_DEFAULTS[mode])) {
    if (filled[name] === undefined) filled[name] = value;
  }
  return filled;
}

/** Parses on every call (it's cheap) so tests and hot reloads always see the live environment. */
export function getEnv(): Env {
  return parseEnv(withLocalDefaults(process.env));
}
