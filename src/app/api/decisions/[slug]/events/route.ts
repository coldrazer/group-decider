import { TrackEventInput } from '@/contracts';
import { getDb } from '@/lib/db';
import { slugParam } from '@/server/api';
import { NextResponse } from 'next/server';

import { browserIdFor } from '@/server/browser-id';
import { apiRoute, readJson } from '@/server/http';
import { clientKey, enforceRateLimit } from '@/server/rate-limit';
import { trackEvent } from '@/server/writes';

export const dynamic = 'force-dynamic';

/**
 * Log a browser-reported event: ballot_opened, receipt_viewed, receipt_shared (with an
 * optional channel), receipt_downloaded or start_own_clicked. Anything else is refused.
 * Each carries the hashed anonymous browser id (src/server/browser-id.ts). 204, no body.
 */
export const POST = apiRoute(
  async (request, context: RouteContext<'/api/decisions/[slug]/events'>) => {
    const slug = await slugParam(context);
    await enforceRateLimit(getDb(), 'events', clientKey(request.headers, request.cookies));
    const input = await readJson(request, TrackEventInput);
    const browser = browserIdFor(request);
    await trackEvent(getDb(), slug, input, { browser: browser.hash });
    const response = new NextResponse(null, {
      status: 204,
      headers: { 'cache-control': 'no-store' },
    });
    browser.issue(response);
    return response;
  },
);
