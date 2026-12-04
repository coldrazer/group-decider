import { notFound } from 'next/navigation';
import { cache } from 'react';

import { getDb } from '@/lib/db';
import { getDecisionView, getResultView } from '@/server/decisions';
import { injectFault } from '@/server/faults';
import { viewerFromCookies } from '@/server/identity';

// cache(): generateMetadata and the page share one query per request.

/**
 * The decision for this slug as this visitor sees it (host flag, their own ballot), or
 * null. Metadata uses this so only the page triggers the 404.
 */
export const findDecision = cache(async (slug: string) =>
  getDecisionView(getDb(), slug, await viewerFromCookies(slug)),
);

/** The decision for this slug, or the 404 page. */
export async function loadDecision(slug: string) {
  await injectFault();
  const decision = await findDecision(slug);
  if (!decision) notFound();
  return decision;
}

/** The frozen result, or null while the decision is still open. */
export const loadResult = cache((slug: string) => getResultView(getDb(), slug));
