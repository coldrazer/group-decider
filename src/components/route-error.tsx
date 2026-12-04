'use client';

import Link from 'next/link';
import { useEffect } from 'react';

import { PageShell } from './page-shell';
import { ErrorState } from './ui/states';

/**
 * What a data screen shows when it can't load: a plain sentence and Retry, which asks
 * the server again (the routes' error.tsx files). Nobody's ballot is lost: everything
 * is saved server-side the moment it's sent.
 */
export function RouteError({
  error,
  retry,
  what,
}: {
  error: Error & { digest?: string };
  retry: () => void;
  what: string;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <PageShell>
      <div className="space-y-6" data-state="error">
        <h1 className="font-display text-3xl font-extrabold tracking-tight">
          Hmm, that didn&rsquo;t load
        </h1>
        <ErrorState
          title={`We couldn’t load ${what}.`}
          message="It’s us, not you. Votes already sent are safe. Try again in a moment."
          onRetry={retry}
          retryLabel="Retry"
        />
        <p className="text-sm text-muted">
          Still stuck?{' '}
          <Link href="/" className="font-semibold underline underline-offset-4">
            Go to the home page
          </Link>
          .
        </p>
      </div>
    </PageShell>
  );
}
