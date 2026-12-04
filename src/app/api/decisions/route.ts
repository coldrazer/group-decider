import { CreateDecisionInput } from '@/contracts';
import { getDb } from '@/lib/db';
import { viewFor } from '@/server/api';
import { browserIdFor } from '@/server/browser-id';
import { clientKey, enforceRateLimit } from '@/server/rate-limit';
import { apiRoute, json, readJson } from '@/server/http';
import { cookieSecure, hostCookieName, setTokenCookie } from '@/server/identity';
import { createDecision } from '@/server/writes';

export const dynamic = 'force-dynamic';

/**
 * Create a decision with its first options. Sets the host cookie; returns the DecisionView.
 * 10 per client per hour (429 past that).
 */
export const POST = apiRoute(async (request) => {
  await enforceRateLimit(getDb(), 'create', clientKey(request.headers, request.cookies));
  const input = await readJson(request, CreateDecisionInput);
  const browser = browserIdFor(request);
  const { slug, hostToken } = await createDecision(getDb(), input, { browser: browser.hash });

  const response = json(await viewFor(request, slug, { host: hostToken }), 201);
  response.headers.set('location', `/api/decisions/${slug}`);
  setTokenCookie(response, hostCookieName(slug), hostToken, cookieSecure(request));
  browser.issue(response);
  return response;
});
