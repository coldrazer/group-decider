import type { NextRequest, NextResponse } from 'next/server';

import { generateToken, hashToken, isTokenShaped } from '@/lib/tokens';

import { cookieSecure } from './identity';

/**
 * An anonymous id per browser, for one statistic: how often "Start your own" leads to a
 * new decision from the same browser within 30 minutes (src/lib/stats.ts). It's a random
 * token in the `gd_browser` cookie, tied to nothing else; events store only its hash
 * (`meta.browser`), so the database can match a click to a creation without holding
 * anything a browser could be recognised by elsewhere.
 *
 * src/proxy.ts gives every browser one on its first page view; the API routes that log
 * the events mint one too if a request arrives without it (scripts, first-ever request).
 */
export const BROWSER_COOKIE = 'gd_browser';
const ONE_YEAR = 60 * 60 * 24 * 365;

export function browserCookieOptions(secure: boolean) {
  return { httpOnly: true, sameSite: 'lax', path: '/', maxAge: ONE_YEAR, secure } as const;
}

/**
 * The browser's id for this request: the cookie's, or a new one. `issue(response)` sets
 * the cookie when it was new, so the next request carries the same id.
 */
export function browserIdFor(request: NextRequest) {
  const existing = request.cookies.get(BROWSER_COOKIE)?.value;
  const id = isTokenShaped(existing) ? existing : generateToken();
  return {
    /** What events store: the id's hash, never the id. */
    hash: hashToken(id),
    issue(response: NextResponse) {
      if (id !== existing) {
        response.cookies.set(BROWSER_COOKIE, id, browserCookieOptions(cookieSecure(request)));
      }
    },
  };
}
