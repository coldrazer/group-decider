import { cookies } from 'next/headers';
import type { NextRequest, NextResponse } from 'next/server';

import { hashToken, isTokenShaped } from '@/lib/tokens';

import { normalizeSlug, type Viewer } from './decisions';

/**
 * Host and voter identity: one random token per decision and role, kept in an httpOnly
 * cookie named after the decision. The database stores only the token's hash
 * (src/lib/tokens.ts).
 *
 *   gd_host_{slug}   set when the decision is created; Decide and adding options check it
 *   gd_voter_{slug}  set by the first ballot; lets that voter change it or add options
 */
export const HOST_COOKIE_PREFIX = 'gd_host_';
export const VOTER_COOKIE_PREFIX = 'gd_voter_';

export const hostCookieName = (slug: string) => `${HOST_COOKIE_PREFIX}${slug}`;
export const voterCookieName = (slug: string) => `${VOTER_COOKIE_PREFIX}${slug}`;

/**
 * httpOnly: page scripts can't read it. SameSite=Lax: another site can't make the
 * browser send it with a POST. Secure: never sent over plain HTTP (browsers make an
 * exception for localhost). Path=/ so the dashboard can find every host cookie.
 */
const COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: 'lax',
  path: '/',
  maxAge: 60 * 60 * 24 * 180,
} as const;

/**
 * Always Secure in production. The one exception is `next dev` reached over plain HTTP
 * on a LAN address (testing from a phone on the same Wi-Fi): browsers drop Secure
 * cookies there, which would silently break voting and Decide.
 */
export function cookieSecure(request: NextRequest): boolean {
  if (process.env.NODE_ENV !== 'development') return true;
  const { protocol, hostname } = request.nextUrl;
  return protocol === 'https:' || hostname === 'localhost' || hostname === '127.0.0.1';
}

export function setTokenCookie(
  response: NextResponse,
  name: string,
  token: string,
  secure = true,
): void {
  response.cookies.set(name, token, { ...COOKIE_OPTIONS, secure });
}

/** A token-shaped cookie value, or null. Anything else is ignored, never hashed. */
export function readToken(request: NextRequest, name: string): string | null {
  const value = request.cookies.get(name)?.value;
  return isTokenShaped(value) ? value : null;
}

/**
 * Who is asking about this decision, as token hashes the read side can match. `issued`
 * holds tokens set by the response being built, which win over the request's cookies.
 */
export function viewerFor(
  request: NextRequest,
  slug: string,
  issued: { host?: string; voter?: string } = {},
): Viewer {
  const hostToken = issued.host ?? readToken(request, hostCookieName(slug));
  const voterToken = issued.voter ?? readToken(request, voterCookieName(slug));
  return {
    hostTokenHash: hostToken && hashToken(hostToken),
    voterTokenHash: voterToken && hashToken(voterToken),
  };
}

/** Who is asking, for server components: the same cookies, read from the request's headers. */
export async function viewerFromCookies(slug: string): Promise<Viewer> {
  const jar = await cookies();
  const lower = normalizeSlug(slug) ?? slug;
  const host = jar.get(hostCookieName(lower))?.value;
  const voter = jar.get(voterCookieName(lower))?.value;
  return {
    hostTokenHash: isTokenShaped(host) ? hashToken(host) : null,
    voterTokenHash: isTokenShaped(voter) ? hashToken(voter) : null,
  };
}
