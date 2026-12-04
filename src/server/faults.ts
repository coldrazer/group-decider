import { cookies } from 'next/headers';

/**
 * Test-only fault injection, so the browser tests can force a screen's loading and
 * error states instead of hoping to catch them. Off unless the server was started with
 * E2E_FAULTS=1 (scripts/e2e-server.mjs does that for the test build only); then a
 * `gd_fault` cookie of `slow` delays the page's data by 1.5 s (the skeleton shows) and
 * `error` makes it throw (the error screen with Retry shows).
 */
export const FAULT_COOKIE = 'gd_fault';
export const SLOW_MS = 1500;

/**
 * Only on the E2E server: the flag, and the throwaway database scripts/e2e-server.mjs
 * creates. A deploy that somehow had E2E_FAULTS set still gets nothing.
 */
const enabled = () =>
  process.env.E2E_FAULTS === '1' && /(^|[/:])data\/e2e\/?$/.test(process.env.DATABASE_URL ?? '');

export async function injectFault() {
  if (!enabled()) return;
  const fault = (await cookies()).get(FAULT_COOKIE)?.value;
  if (fault === 'slow') await new Promise((resolve) => setTimeout(resolve, SLOW_MS));
  if (fault === 'error') throw new Error('Forced by the gd_fault cookie (E2E_FAULTS=1)');
}
