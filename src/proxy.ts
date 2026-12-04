import { NextResponse, type NextRequest } from 'next/server';

import { getDb } from '@/lib/db';
import { sameSecret } from '@/lib/same-secret';

/**
 * Runs before every page renders, for three things that must happen before the response
 * starts. Pages with a loading skeleton stream, and a streamed response is already a
 * 200 by the time the page itself could say "not found" (Next's docs: loading.js →
 * Status codes), so the checks that decide a 404 live here:
 *
 * 1. /dashboard/stats needs `?key=` equal to STATS_KEY; otherwise it's a real 404, so the
 *    page can't be told apart from one that doesn't exist.
 * 2. /d/[slug], /result and /receipt for a slug that isn't a decision: a real 404.
 * 3. Every browser gets an anonymous id cookie on its first page view (src/server/
 *    browser-id.ts explains what it's for and why it's hashed before it's stored).
 *
 * API routes aren't matched: they answer with their own statuses and mint the id
 * themselves when it's missing.
 */
const BROWSER_COOKIE = 'gd_browser';
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const SLUG_PATTERN = /^[2-9a-km-np-z]{8}$/;
const DECISION_PAGE = /^\/d\/([^/]+)(?:\/(?:result|receipt))?\/?$/;

/** A path no route matches, so Next renders the app's not-found page with a 404. */
const NOT_FOUND = '/__not-found';

function randomId() {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
}

async function decisionExists(slug: string) {
  const normalized = slug.toLowerCase();
  if (!SLUG_PATTERN.test(normalized)) return false;
  const row = await getDb().decision.findUnique({
    where: { slug: normalized },
    select: { id: true },
  });
  return row !== null;
}

export async function proxy(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;
  let response: NextResponse | null = null;

  if (pathname === '/dashboard/stats' || pathname === '/dashboard/stats/') {
    const key = process.env.STATS_KEY?.trim();
    const given = searchParams.get('key') ?? '';
    if (!key || !sameSecret(given, key)) response = notFound(request);
  }

  const slug = DECISION_PAGE.exec(pathname)?.[1];
  if (slug !== undefined && !(await decisionExists(slug))) response = notFound(request);

  response ??= NextResponse.next();
  if (!TOKEN_PATTERN.test(request.cookies.get(BROWSER_COOKIE)?.value ?? '')) {
    const { protocol, hostname } = request.nextUrl;
    const secure =
      process.env.NODE_ENV !== 'development' ||
      protocol === 'https:' ||
      hostname === 'localhost' ||
      hostname === '127.0.0.1';
    response.cookies.set(BROWSER_COOKIE, randomId(), {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 365,
      secure,
    });
  }
  return response;
}

const notFound = (request: NextRequest) =>
  NextResponse.rewrite(new URL(NOT_FOUND, request.url), { status: 404 });

export const config = {
  // Pages only: not the API, Next's assets, icons or link-preview images.
  matcher: ['/((?!api/|_next/|icon\\.svg|favicon\\.ico|.*opengraph-image).*)'],
};
