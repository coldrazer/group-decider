import { headers } from 'next/headers';

/**
 * APP_URL when it is a usable http(s) URL. Read straight from the environment so link
 * previews can be built during `next build`, before the production secret exists. Boot
 * still refuses a bad APP_URL (src/lib/env.ts) when the server actually starts.
 */
function configuredOrigin(): URL | undefined {
  const raw = process.env.APP_URL?.trim();
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    if (url.protocol === 'http:' || url.protocol === 'https:') return url;
  } catch {
    return undefined;
  }
  return undefined;
}

/**
 * The app's public origin, for absolute URLs that leave the page: link-preview images
 * (og:image must be absolute) and the receipt's "Start yours →" line. APP_URL when set;
 * otherwise the origin the request came in on, as the proxy reports it.
 */
export async function publicOrigin(): Promise<URL> {
  const configured = configuredOrigin();
  if (configured) return configured;
  const incoming = await headers();
  const host = incoming.get('x-forwarded-host')?.split(',')[0]?.trim() || incoming.get('host');
  const proto =
    incoming.get('x-forwarded-proto')?.split(',')[0]?.trim() ||
    (host?.startsWith('localhost') || host?.startsWith('127.') ? 'http' : 'https');
  return new URL(`${proto}://${host ?? 'localhost'}`);
}
