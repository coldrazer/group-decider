import type { NextRequest } from 'next/server';

import type { DecisionView } from '@/contracts';
import { getDb } from '@/lib/db';

import { getDecisionView, normalizeSlug } from './decisions';
import { notFound } from './errors';
import { viewerFor } from './identity';

/**
 * Shared by the route handlers in src/app/api/decisions: the slug from the URL, and the
 * DecisionView every successful write returns, as seen by the caller.
 */

/** The lowercase slug from the route, or a 404 for anything that can't be one. */
export async function slugParam(context: { params: Promise<{ slug: string }> }): Promise<string> {
  const slug = normalizeSlug((await context.params).slug);
  if (!slug) throw notFound();
  return slug;
}

/**
 * The decision as this caller sees it. `cookies` are tokens issued by this same
 * response, which the request couldn't carry yet.
 */
export async function viewFor(
  request: NextRequest,
  slug: string,
  cookies: { host?: string; voter?: string } = {},
): Promise<DecisionView> {
  const viewer = viewerFor(request, slug, cookies);
  const view = await getDecisionView(getDb(), slug, viewer);
  if (!view) throw notFound();
  return view;
}
