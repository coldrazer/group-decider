import Link from 'next/link';

import { ExampleReceipt } from '@/components/example-receipt';
import { SiteFooter, SiteHeader } from '@/components/site-header';

/** A miniature of what each step looks like in the app, drawn with the app's own classes. */
function StepPreview({ step }: { step: 0 | 1 | 2 }) {
  if (step === 0) {
    return (
      <div aria-hidden="true" className="flex flex-wrap gap-2">
        {['Sushi Zen', 'Pho Saigon', 'Taco Loco'].map((name) => (
          <span
            key={name}
            className="rounded-full border border-line bg-surface-sunken px-3 py-1.5 text-sm font-semibold"
          >
            {name}
          </span>
        ))}
        <span className="rounded-full border-[1.5px] border-dashed border-accent-ink px-3 py-1.5 text-sm font-semibold text-accent-ink">
          + Ramen spot ✨
        </span>
      </div>
    );
  }
  if (step === 1) {
    return (
      <div aria-hidden="true" className="grid grid-cols-3 gap-2">
        {[
          ['👍', 'Like', '1'],
          ['😐', 'Neutral', ''],
          ['👎', 'Dislike', ''],
        ].map(([emoji, label, pressed]) => (
          <span
            key={label}
            data-rating="1"
            data-pressed={pressed ? 'true' : undefined}
            className="vote-btn"
          >
            <span className="emoji">{emoji}</span>
            {label}
          </span>
        ))}
      </div>
    );
  }
  return (
    <div aria-hidden="true" className="flex flex-wrap items-center gap-2">
      <span className="font-display text-2xl font-extrabold">Pho Saigon</span>
      <span className="rounded-full bg-success-soft px-3 py-1 text-sm font-bold text-success-ink ring-1 ring-success">
        Nobody hates it 💚
      </span>
    </div>
  );
}

const steps = [
  {
    title: 'Create & share',
    body: 'Name it, add a few options or tap ✨ Suggest, then drop one link in the group chat.',
  },
  {
    title: 'Everyone taps',
    body: 'A name, a 👍 😐 👎 per option, one veto, and limits like budget or dietary needs. About 20 seconds, no account.',
  },
  {
    title: 'Lock it in',
    body: 'The host taps Decide. The rules pick, an AI explains why in plain words, and everyone gets the receipt.',
  },
];

const rules = [
  {
    label: 'Hard limits first',
    body: 'Vetoes, budgets and dietary needs knock options out before anything is counted. No outvoting someone’s allergy.',
  },
  {
    label: 'Nobody hates it',
    body: 'Of what’s left, we pick the option whose least happy voter is happiest, not the one with the loudest fans.',
  },
  {
    label: 'Compromises on record',
    body: 'The receipt shows who gave ground and why, so the result never feels rigged.',
  },
];

function StartButton() {
  return (
    <Link href="/new" className="btn btn-primary">
      Start a decision
      <span aria-hidden="true">→</span>
    </Link>
  );
}

export default function HomePage() {
  return (
    <>
      <SiteHeader />

      <main id="main" tabIndex={-1} className="outline-none">
        <section className="mx-auto grid w-full max-w-6xl items-center gap-14 px-5 pt-12 pb-20 sm:px-8 sm:pt-20 lg:grid-cols-[1.1fr_1fr] lg:gap-10 lg:pt-24 lg:pb-28">
          <div>
            <p className="rise inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1 text-sm font-medium text-muted">
              <span aria-hidden="true" className="size-1.5 rounded-full bg-accent" />
              Under a minute · voters need no account
            </p>
            <h1
              className="rise mt-6 font-display text-[2.75rem] leading-[1.02] font-extrabold tracking-[-0.03em] text-balance sm:text-6xl lg:text-7xl"
              style={{ '--delay': '60ms' } as React.CSSProperties}
            >
              Settle the group chat in <span className="text-accent-ink">under a&nbsp;minute.</span>
            </h1>
            <p
              className="rise mt-6 max-w-xl text-lg leading-relaxed text-muted text-pretty sm:text-xl"
              style={{ '--delay': '120ms' } as React.CSSProperties}
            >
              Share one link. Everyone rates the options, spends one veto and sets their limits. A
              fairness engine picks the option nobody hates and hands everyone a receipt that shows
              the math.
            </p>
            <div
              className="rise mt-9 flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:gap-6"
              style={{ '--delay': '180ms' } as React.CSSProperties}
            >
              <StartButton />
              <a
                href="#how-it-works"
                className="inline-flex min-h-11 items-center rounded px-1 font-medium text-ink underline decoration-line-strong decoration-2 underline-offset-[6px] transition-colors hover:decoration-accent"
              >
                See how it works
              </a>
            </div>
          </div>

          <div className="rise" style={{ '--delay': '240ms' } as React.CSSProperties}>
            <ExampleReceipt />
          </div>
        </section>

        <section
          id="how-it-works"
          aria-labelledby="how-it-works-title"
          className="scroll-mt-6 border-y border-line bg-surface-sunken"
        >
          <div className="mx-auto w-full max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
            <h2
              id="how-it-works-title"
              className="font-display text-3xl font-bold tracking-tight sm:text-4xl"
            >
              Three taps between &ldquo;where should we go?&rdquo; and done.
            </h2>
            <ol className="mt-10 grid gap-5 lg:grid-cols-3">
              {steps.map((step, index) => (
                <li key={step.title} className="card flex flex-col gap-5 p-6 sm:p-7">
                  <div className="flex items-baseline gap-3">
                    <span className="font-mono text-sm font-bold text-accent-ink">
                      0{index + 1}
                    </span>
                    <h3 className="font-display text-xl font-bold tracking-tight">{step.title}</h3>
                  </div>
                  <div className="rounded-tile bg-canvas p-4">
                    <StepPreview step={index as 0 | 1 | 2} />
                  </div>
                  <p className="leading-relaxed text-muted">{step.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section
          id="how-its-fair"
          aria-labelledby="how-its-fair-title"
          className="mx-auto w-full max-w-6xl scroll-mt-6 px-5 py-16 sm:px-8 sm:py-24"
        >
          <div className="grid gap-10 lg:grid-cols-[1fr_1.4fr] lg:gap-16">
            <div>
              <p className="font-mono text-sm font-bold tracking-[0.18em] text-accent-ink uppercase">
                How it&rsquo;s fair
              </p>
              <h2
                id="how-its-fair-title"
                className="mt-3 font-display text-3xl font-bold tracking-tight text-balance sm:text-4xl"
              >
                The math picks. The AI only explains.
              </h2>
              <p className="mt-4 text-lg leading-relaxed text-muted">
                The winner comes from fixed rules that give the same answer every time for the same
                votes. The AI writes the verdict afterwards and can&rsquo;t change the result.
              </p>
            </div>
            <ol className="divide-y divide-line border-y border-line">
              {rules.map((rule, index) => (
                <li key={rule.label} className="grid gap-1 py-6 sm:grid-cols-[3rem_1fr] sm:gap-4">
                  <span aria-hidden="true" className="font-mono text-sm text-muted sm:pt-1">
                    0{index + 1}
                  </span>
                  <div>
                    <h3 className="font-display text-xl font-bold tracking-tight">{rule.label}</h3>
                    <p className="mt-1.5 leading-relaxed text-muted">{rule.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section aria-labelledby="cta-title" className="px-5 sm:px-8">
          <div className="mx-auto flex w-full max-w-6xl flex-col items-start gap-6 rounded-sheet bg-ink px-7 py-12 text-canvas sm:flex-row sm:items-center sm:justify-between sm:px-12">
            <div>
              <h2 id="cta-title" className="font-display text-3xl font-bold tracking-tight">
                Friday isn&rsquo;t going to decide itself.
              </h2>
              <p className="mt-2 text-canvas/75">
                One link. Everyone weighs in. Done before the bill.
              </p>
            </div>
            <Link
              href="/new"
              className="inline-flex min-h-13 items-center gap-2 rounded-full bg-canvas px-6 font-semibold text-ink transition-transform hover:-translate-y-px active:scale-[0.98]"
            >
              Start a decision <span aria-hidden="true">→</span>
            </Link>
          </div>
        </section>
      </main>

      <SiteFooter />
    </>
  );
}
