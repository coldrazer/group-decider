import type { Metadata } from 'next';
import Link from 'next/link';

import { PageShell } from '@/components/page-shell';
import { ReceiptPanel } from '@/components/receipt-panel';
import { StartOwnButton } from '@/components/start-own-button';
import { EmptyState } from '@/components/ui/states';

import { findDecision, loadDecision, loadResult } from '../data';
import { DecisionHeader } from '../decision-header';
import { receiptFor, shareMetadata } from '../share-meta';

export const dynamic = 'force-dynamic';

export async function generateMetadata(props: PageProps<'/d/[slug]/receipt'>): Promise<Metadata> {
  const { slug } = await props.params;
  const decision = await findDecision(slug);
  if (!decision) return { title: 'Decision not found' };
  return shareMetadata(decision, `Fairness Receipt: ${decision.title}`);
}

/** The shareable receipt: the 1080×1350 card, Download PNG, Share, and "Start your own". */
export default async function ReceiptPage(props: PageProps<'/d/[slug]/receipt'>) {
  const { slug } = await props.params;
  const decision = await loadDecision(slug);
  const result = await loadResult(slug);

  return (
    <PageShell>
      <DecisionHeader decision={decision} current="receipt" />

      {!result ? (
        <div className="mt-8">
          <EmptyState
            icon="🧾"
            title="No receipt yet"
            action={
              <Link href={`/d/${decision.slug}`} className="btn btn-secondary">
                Back to the ballot
              </Link>
            }
          >
            The Fairness Receipt is printed when the host decides. Until then, there&rsquo;s still
            time to vote.
          </EmptyState>
        </div>
      ) : (
        <div className="mx-auto mt-8 max-w-md space-y-6">
          <ReceiptPanel receipt={await receiptFor(decision, result)} />
          <div className="card p-5 text-center sm:p-6">
            <p className="font-display text-lg font-bold">
              Got a group chat that can&rsquo;t decide?
            </p>
            <p className="mt-1 text-sm text-muted">One link, a minute of tapping, no arguments.</p>
            <StartOwnButton slug={decision.slug} className="btn btn-primary mt-4 w-full" />
          </div>
        </div>
      )}
    </PageShell>
  );
}
