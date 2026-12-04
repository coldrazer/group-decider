import type { Metadata } from 'next';
import Link from 'next/link';

import { PageShell } from '@/components/page-shell';
import { ReceiptPanel } from '@/components/receipt-panel';
import { Reveal } from '@/components/reveal';
import { StartOwnButton } from '@/components/start-own-button';
import { EmptyState } from '@/components/ui/states';
import { Truncate } from '@/components/ui/truncate';
import type { Rule } from '@/contracts';
import { aiEnabled } from '@/lib/ai';
import { LocalTime } from '@/components/local-time';
import { formatMean, plural, priceLabel, ratingEmoji } from '@/lib/format';
import { RULE_ICON } from '@/lib/receipt';
import { agentTextWaitMs } from '@/server/verdict';

import { findDecision, loadDecision, loadResult } from '../data';
import { DecisionHeader } from '../decision-header';
import { shareMetadata, receiptFor } from '../share-meta';
import { Explanation } from './explanation';

export const dynamic = 'force-dynamic';

export async function generateMetadata(props: PageProps<'/d/[slug]/result'>): Promise<Metadata> {
  const { slug } = await props.params;
  const decision = await findDecision(slug);
  if (!decision) return { title: 'Decision not found' };
  return shareMetadata(decision, `Result: ${decision.title}`);
}

const RULE_NAME: Record<Rule, string> = { veto: 'veto', budget: 'budget', dietary: 'dietary' };

/** What won and why, rendered from the frozen result row. */
export default async function ResultPage(props: PageProps<'/d/[slug]/result'>) {
  const { slug } = await props.params;
  const decision = await loadDecision(slug);
  const result = await loadResult(slug);

  if (!result) {
    return (
      <PageShell>
        <DecisionHeader decision={decision} current="result" />
        <div className="mt-8">
          <EmptyState
            icon="⏳"
            title="No result yet"
            action={
              <Link href={`/d/${decision.slug}`} className="btn btn-secondary">
                Back to the ballot
              </Link>
            }
          >
            {plural(decision.voters.length, 'person has', 'people have')} voted so far. The result
            appears here once the host decides.
          </EmptyState>
        </div>
      </PageShell>
    );
  }

  const receipt = await receiptFor(decision, result);
  const names = [
    ...result.ranking.map(({ option }) => option.name),
    ...result.eliminated.map(({ option }) => option.name),
  ];
  const mvp = result.compromises[0]?.voterId;

  return (
    <PageShell width="wide">
      <div className="mx-auto max-w-xl lg:max-w-none">
        <DecisionHeader decision={decision} current="result" />
      </div>

      <div className="mx-auto mt-8 grid max-w-xl gap-6 lg:max-w-none lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:gap-10">
        <div className="min-w-0 space-y-6">
          <section aria-labelledby="winner" className="card overflow-hidden text-center">
            <div className="bg-accent-soft px-5 pt-7 pb-8 sm:px-8">
              <p className="font-mono text-caption font-bold tracking-[0.18em] text-accent-ink uppercase">
                And the pick is…
              </p>
              <div className="mt-3">
                <Reveal
                  names={names}
                  winner={result.winner.name}
                  seed={result.slug}
                  headingId="winner"
                />
              </div>
              <div className="after-reveal mt-4 flex flex-wrap items-center justify-center gap-2">
                {result.nobodyHatesIt && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-success-soft px-4 py-1.5 font-bold text-success-ink ring-1 ring-success">
                    Nobody hates it 💚
                  </span>
                )}
                <span className="inline-flex items-center rounded-full bg-surface px-4 py-1.5 font-mono text-sm font-semibold">
                  {priceLabel(result.winner.priceTier)}
                </span>
              </div>
            </div>
            <div
              className="after-reveal space-y-2 px-5 py-4 text-sm text-muted sm:px-8"
              style={{ '--delay': '120ms' } as React.CSSProperties}
            >
              {result.runnerUp && (
                <p>
                  Runner-up: <span className="font-semibold text-ink">{result.runnerUp.name}</span>
                </p>
              )}
              <p>
                Decided <LocalTime iso={result.decidedAt} /> · {plural(result.voterCount, 'voter')}
              </p>
            </div>
          </section>

          <section aria-label="Why it won" className="card p-5 sm:p-6">
            <Explanation
              slug={decision.slug}
              text={result.explanation}
              source={result.explanationSource}
              engineVersion={result.engineVersion}
              waitMs={aiEnabled() ? agentTextWaitMs(result.explanationSource, result.decidedAt) : 0}
            />
          </section>

          <section aria-labelledby="ruled-out" className="card p-5 sm:p-6">
            <h2 id="ruled-out" className="font-display text-xl font-bold">
              Ruled out
            </h2>
            {result.relaxations.length > 0 && (
              <ul className="mt-3 space-y-2">
                {result.relaxations.map(({ rule, detail }, index) => (
                  <li
                    key={`${rule}-${index}`}
                    className="rounded-control bg-warn-soft px-4 py-3 text-sm"
                  >
                    <span className="font-semibold text-warn-ink">We bent a rule: </span>
                    {detail}
                  </li>
                ))}
              </ul>
            )}
            {result.eliminated.length === 0 ? (
              <p className="mt-2 text-muted">
                Nothing: every option passed everyone&rsquo;s limits.
              </p>
            ) : (
              <ul className="mt-4 space-y-3">
                {result.eliminated.map(({ option, reasons }) => (
                  <li key={option.id} className="flex gap-3 rounded-tile bg-surface-sunken p-4">
                    <span aria-hidden="true" className="text-2xl leading-none">
                      {RULE_ICON[reasons[0].rule]}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">
                        <Truncate text={option.name} className="text-left" />
                      </p>
                      <ul className="mt-1 space-y-0.5 text-sm text-muted">
                        {reasons.map((reason, index) => (
                          <li key={index}>
                            <span aria-hidden="true">{RULE_ICON[reason.rule]} </span>
                            <span className="sr-only">{RULE_NAME[reason.rule]}: </span>
                            {reason.text}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="compromises" className="card p-5 sm:p-6">
            <h2 id="compromises" className="font-display text-xl font-bold">
              Who gave ground
            </h2>
            {result.compromises.length === 0 ? (
              <p className="mt-2 text-muted">
                Nobody: everyone rated the winner as highly as anything left.
              </p>
            ) : (
              <ul className="mt-4 space-y-2">
                {result.compromises.map((entry) => (
                  <li key={entry.voterId} className="flex items-start gap-3">
                    <span aria-hidden="true" className="text-xl leading-6">
                      {entry.voterId === mvp ? '🙏' : '🤝'}
                    </span>
                    <p className="min-w-0 flex-1">
                      <span className="font-semibold">{entry.voterName}</span>
                      {entry.voterId === mvp && (
                        <span className="ml-2 rounded-full bg-accent-soft px-2 py-0.5 text-caption font-bold text-accent-ink">
                          MVP
                        </span>
                      )}
                      <span className="block text-sm text-muted">
                        rated the winner {ratingEmoji[entry.winnerVote]}, would have preferred{' '}
                        {entry.bestOption.name} ({ratingEmoji[entry.bestVote]})
                      </span>
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="scores" className="card overflow-x-auto p-5 sm:p-6">
            <h2 id="scores" className="font-display text-xl font-bold">
              How it scored
            </h2>
            <p className="mt-1 text-sm text-muted">
              The pick is the option whose least happy voter is happiest.
            </p>
            <table className="mt-4 w-full text-left text-sm">
              <thead>
                <tr className="border-b border-line text-muted">
                  <th scope="col" className="py-2 pr-3 font-semibold">
                    Option
                  </th>
                  <th scope="col" className="py-2 pr-3 font-semibold">
                    Worst vote
                  </th>
                  <th scope="col" className="py-2 pr-3 font-semibold">
                    Average
                  </th>
                  <th scope="col" className="py-2 font-semibold">
                    👍 / 👎
                  </th>
                </tr>
              </thead>
              <tbody>
                {result.ranking.map((score) => (
                  <tr key={score.option.id} className="border-b border-line last:border-0">
                    <td className="max-w-[10rem] py-2 pr-3 font-medium">
                      <Truncate text={score.option.name} className="text-left" />
                    </td>
                    <td className="py-2 pr-3">{ratingEmoji[score.min]}</td>
                    <td className="py-2 pr-3 font-mono">{formatMean(score.mean)}</td>
                    <td className="py-2 font-mono">
                      {score.ups} / {score.downs}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>

        <aside aria-label="Share the result" className="space-y-4 lg:sticky lg:top-6">
          <ReceiptPanel receipt={receipt} />
          <StartOwnButton slug={decision.slug} className="btn btn-primary w-full" />
        </aside>
      </div>
    </PageShell>
  );
}
