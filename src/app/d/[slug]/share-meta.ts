import type { Metadata } from 'next';

import type { DecisionView, ResultView } from '@/contracts';
import { APP_NAME } from '@/lib/app';
import { receiptData, shareSummary, shareTitle } from '@/lib/receipt';
import { publicOrigin } from '@/server/origin';

/** The receipt as this deployment prints it ("Start yours → <its own address>"). */
export async function receiptFor(decision: DecisionView, result: ResultView) {
  const { origin } = await publicOrigin();
  return receiptData(result, { firstVoteAt: decision.firstVoteAt, origin });
}

/**
 * Link-preview tags for the result and receipt pages: a pasted link shows "🏆 Pho Saigon
 * won Friday dinner" with "Nobody hates it 💚 · 5 people · decided in 42 sec" and the
 * card from the segment's opengraph-image. The image URL must be absolute, hence the
 * metadataBase from the public origin.
 */
export async function shareMetadata(decision: DecisionView, pageTitle: string): Promise<Metadata> {
  const metadataBase = await publicOrigin();
  if (!decision.result) {
    const title = `Help us pick: ${decision.title}`;
    const description = 'Voting is still open. Add your 👍 😐 👎 in 20 seconds, no account needed.';
    return {
      metadataBase,
      title: pageTitle,
      description,
      openGraph: { title, description, siteName: APP_NAME, type: 'website' },
      twitter: { card: 'summary_large_image', title, description },
    };
  }
  const receipt = await receiptFor(decision, decision.result);
  const title = shareTitle(receipt);
  const description = `${shareSummary(receipt)}. See the Fairness Receipt, then start your own.`;
  return {
    metadataBase,
    title: pageTitle,
    description,
    openGraph: { title, description, siteName: APP_NAME, type: 'article' },
    twitter: { card: 'summary_large_image', title, description },
  };
}
