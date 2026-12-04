import { createHash } from 'node:crypto';

import { Prisma, type PrismaClient } from '@/generated/prisma/client';
import { getEnv } from '@/lib/env';

import { BROWSER_COOKIE } from './browser-id';
import { ApiProblem } from './errors';

/**
 * Rate limits, counted in Postgres so they hold across restarts and across app
 * instances: one row per key and fixed window, bumped atomically with
 * `INSERT … ON CONFLICT DO UPDATE … RETURNING hits`. A fixed window lets a client burst up
 * to twice the limit across a window boundary; that's accepted for this app.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export const RATE_LIMITS = {
  /** POST /api/decisions, per client. */
  create: {
    limit: 10,
    windowMs: HOUR,
    message: 'You’ve started a lot of decisions in the last hour. Try again a bit later.',
  },
  /** POST …/ballot (including every autosaved tap), per client per decision. */
  ballot: {
    limit: 30,
    windowMs: MINUTE,
    message: 'That’s a lot of changes in one minute. Wait a moment, then try again.',
  },
  /** POST …/events, per client. */
  events: { limit: 60, windowMs: MINUTE, message: 'Too many requests. Try again in a minute.' },
  /** ✨ Suggest requests (either route), per client. The AI calls have their own quotas. */
  suggest: {
    limit: 20,
    windowMs: MINUTE,
    message: 'That’s a lot of ideas at once. Try again in a minute.',
  },
  /** AI calls from /new, where there's no decision to charge: past this, the classics. */
  draftSuggestAi: { limit: 10, windowMs: 10 * MINUTE, message: '' },
} as const;

export type RateLimitName = keyof typeof RATE_LIMITS;

/**
 * Who is asking, for rate limits. Behind a proxy, the address the proxy itself added: the
 * last `X-Forwarded-For` entry (TRUST_PROXY_HOPS counts proxies in front of the app; the
 * entries before them are whatever the client sent, so they're never trusted). With no
 * forwarded address (the dev preview, a bare `next start`), the anonymous browser id, so
 * one visitor can't use up everyone's budget; failing both, one shared bucket.
 */
export function clientKey(
  headers: Headers,
  cookies?: { get(name: string): { value: string } | undefined },
) {
  const hops = getEnv().TRUST_PROXY_HOPS;
  const forwarded = (headers.get('x-forwarded-for') ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  const address = hops > 0 ? forwarded.at(-hops) : undefined;
  if (address) return `ip:${address}`;
  const realIp = headers.get('x-real-ip')?.trim();
  if (hops > 0 && realIp) return `ip:${realIp}`;
  const browser = cookies?.get(BROWSER_COOKIE)?.value;
  if (browser) return `browser:${createHash('sha256').update(browser).digest('hex').slice(0, 32)}`;
  return 'anonymous';
}

/**
 * Counts one request against `rule` for `key`; true while within the limit. Limits are
 * multiplied by RATE_LIMIT_SCALE (the E2E server, which drives everything from one
 * address, sets it high; production leaves it at 1).
 */
export async function takeRateLimit(
  db: PrismaClient,
  name: RateLimitName,
  key: string,
  now: Date = new Date(),
): Promise<{ ok: true } | { ok: false; retryAfterSeconds: number }> {
  const rule = RATE_LIMITS[name];
  const limit = rule.limit * getEnv().RATE_LIMIT_SCALE;
  const windowStart = new Date(Math.floor(now.getTime() / rule.windowMs) * rule.windowMs);
  const bucket = `${name}:${key}`.slice(0, 200);
  const [row] = await db.$queryRaw<{ hits: number }[]>(Prisma.sql`
    INSERT INTO rate_limit (key, window_start, hits)
    VALUES (${bucket}, ${windowStart}::timestamptz, 1)
    ON CONFLICT (key, window_start) DO UPDATE SET hits = rate_limit.hits + 1
    RETURNING hits
  `);
  // Now and then, drop windows that ended over a day ago; nothing reads them.
  if (Math.random() < 0.01) {
    await db.$executeRaw`DELETE FROM rate_limit WHERE window_start < ${new Date(now.getTime() - 24 * HOUR)}::timestamptz`;
  }
  if ((row?.hits ?? 1) <= limit) return { ok: true };
  const resetsAt = windowStart.getTime() + rule.windowMs;
  return {
    ok: false,
    retryAfterSeconds: Math.max(1, Math.ceil((resetsAt - now.getTime()) / 1000)),
  };
}

/** takeRateLimit, but over the limit throws a 429 `rate_limited` with Retry-After. */
export async function enforceRateLimit(
  db: PrismaClient,
  name: Exclude<RateLimitName, 'draftSuggestAi'>,
  key: string,
  now?: Date,
): Promise<void> {
  const result = await takeRateLimit(db, name, key, now);
  if (!result.ok) {
    throw new ApiProblem(
      'rate_limited',
      RATE_LIMITS[name].message,
      undefined,
      result.retryAfterSeconds,
    );
  }
}
