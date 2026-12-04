import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import Link from 'next/link';

import { PageShell } from '@/components/page-shell';
import { getDb } from '@/lib/db';
import { getDashboard, hostClaims } from '@/server/dashboard';
import { SEED_HOST_TOKEN } from '@/server/db/seed';
import { injectFault } from '@/server/faults';

import { MyDecisions } from './my-decisions';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Your decisions',
  // A host link carries the host token in its query string: keep it out of
  // Referer headers and search indexes.
  referrer: 'no-referrer',
  robots: { index: false, follow: false },
};

/**
 * The host's dashboard: decisions hosted from this browser (each `gd_host_{slug}` cookie
 * checked against its own decision) or a host link (?host=<token>), with live panels.
 * No key needed: it only ever shows the caller's own decisions.
 */
export default async function DashboardPage(props: PageProps<'/dashboard'>) {
  await injectFault();
  const { host } = await props.searchParams;
  const hostLink = typeof host === 'string' ? host : undefined;
  const view = await getDashboard(getDb(), hostClaims((await cookies()).getAll(), hostLink));

  return (
    <PageShell width="wide">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl font-extrabold tracking-tight sm:text-5xl">
            Your decisions
          </h1>
          <p className="mt-2 text-muted">
            Live while voting is open. Votes stay secret until you decide.
          </p>
        </div>
        {view.decisions.length > 0 && (
          <Link href="/new" className="btn btn-secondary">
            <span aria-hidden="true">+</span> New
          </Link>
        )}
      </div>

      <div className="mt-8">
        <MyDecisions initial={view} hostLink={hostLink} />
      </div>

      {view.decisions.length === 0 && process.env.NODE_ENV === 'development' && (
        <p className="mt-6 text-center text-sm text-muted">
          Development: the demo data is hosted by the seed host.{' '}
          <Link href={`/dashboard?host=${SEED_HOST_TOKEN}`} className="underline">
            Open its dashboard
          </Link>
          .
        </p>
      )}
    </PageShell>
  );
}
