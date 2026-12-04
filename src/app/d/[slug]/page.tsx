import type { Metadata } from 'next';

import { PageShell } from '@/components/page-shell';

import { findDecision, loadDecision } from './data';
import { DecisionHeader } from './decision-header';
import { ClosedCard, DecisionRoom } from './room';
import { shareMetadata } from './share-meta';
import { VoterList } from './voter-list';

export const dynamic = 'force-dynamic';

export async function generateMetadata(props: PageProps<'/d/[slug]'>): Promise<Metadata> {
  const { slug } = await props.params;
  const decision = await findDecision(slug);
  if (!decision) return { title: 'Decision not found' };
  return shareMetadata(decision, decision.title);
}

/**
 * The link everyone gets. While voting is open it's the live room (ballot, plus the
 * host's panel for the host); otherwise the decision's status. It renders from the
 * database on every load, so a reload always shows the current state.
 */
export default async function DecisionPage(props: PageProps<'/d/[slug]'>) {
  const { slug } = await props.params;
  const decision = await loadDecision(slug);

  return (
    <PageShell>
      <DecisionHeader decision={decision} current="vote" />

      {decision.status === 'open' ? (
        <DecisionRoom initial={decision} />
      ) : (
        <div className="mt-8 space-y-6">
          <ClosedCard decision={decision} />
          <section aria-labelledby="voters" className="card p-5 sm:p-6">
            <VoterList voters={decision.voters} />
          </section>
        </div>
      )}
    </PageShell>
  );
}
