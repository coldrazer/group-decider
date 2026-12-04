import type { Metadata } from 'next';

import { PageShell } from '@/components/page-shell';
import { getDb } from '@/lib/db';
import { getDecisionView } from '@/server/decisions';
import { injectFault } from '@/server/faults';

import { NewDecisionForm } from './new-decision-form';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Start a decision' };

/**
 * The decision builder. `/new?from=<slug>` is where a result's "Start your own" lands:
 * it starts from that decision's category.
 */
export default async function NewDecisionPage(props: PageProps<'/new'>) {
  await injectFault();
  const { from } = await props.searchParams;
  const source = typeof from === 'string' ? await getDecisionView(getDb(), from) : null;

  return (
    <PageShell cta={false}>
      <h1 className="font-display text-4xl font-extrabold tracking-tight sm:text-5xl">
        Start a decision
      </h1>
      {source ? (
        <p className="mt-3 text-lg text-muted">
          Started from the receipt for &ldquo;{source.title}&rdquo;. Your own decision, your own
          group.
        </p>
      ) : (
        <p className="mt-3 text-lg text-muted">
          Name it, add a few options, then drop one link in the group chat.
        </p>
      )}

      <NewDecisionForm defaultCategory={source?.category} />
    </PageShell>
  );
}
