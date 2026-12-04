/**
 * A static, illustrative Fairness Receipt for the landing page. The data is made
 * up; the real receipt renders from a decision's stored engine ledger.
 */

type Line = {
  option: string;
  outcome: string;
  mark: '✓' | '✕' | '·';
  tone: 'yes' | 'no' | 'muted';
};

const lines: Line[] = [
  { option: 'Taco Loco', outcome: 'vetoed by Sam', mark: '✕', tone: 'no' },
  { option: 'Ember Steak', outcome: "over Maya's $$", mark: '✕', tone: 'no' },
  { option: 'Green Bowl', outcome: 'worst vote 👎', mark: '·', tone: 'muted' },
  { option: 'Pho Saigon', outcome: 'worst vote 😐', mark: '✓', tone: 'yes' },
];

const toneClass = { yes: 'text-success-ink', no: 'text-danger-ink', muted: 'text-muted' } as const;

export function ExampleReceipt() {
  return (
    <figure className="relative mx-auto w-full max-w-[22rem] drop-shadow-[0_24px_36px_rgb(var(--shadow-rgb)/0.18)] sm:rotate-[1.5deg]">
      <div className="receipt-edge bg-surface px-6 pt-8 pb-9 font-mono text-[0.8125rem] leading-relaxed">
        <div className="flex items-baseline justify-between gap-3">
          <span className="font-bold tracking-[0.18em] uppercase">Fairness receipt</span>
          <span className="text-muted">#FRI-0412</span>
        </div>
        <p className="mt-1 text-muted">Friday dinner · 4 voters · 1 veto</p>

        <div className="rule-dashed my-4" />

        <div className="flex items-baseline justify-between">
          <span className="text-muted">WINNER</span>
          <span className="font-display text-xl font-bold tracking-tight">Pho Saigon</span>
        </div>

        <div className="rule-dashed my-4" />

        <ul className="space-y-1.5">
          {lines.map((line) => (
            <li key={line.option} className="flex items-baseline gap-2">
              <span className="min-w-0 flex-1 truncate">{line.option}</span>
              <span className="text-muted">{line.outcome}</span>
              <span
                aria-hidden="true"
                className={`w-3 text-right font-bold ${toneClass[line.tone]}`}
              >
                {line.mark}
              </span>
            </li>
          ))}
        </ul>

        <div className="rule-dashed my-4" />

        <dl className="space-y-1">
          <div className="flex justify-between gap-3">
            <dt className="text-muted">Rated it 👎</dt>
            <dd>nobody</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted">Gave ground</dt>
            <dd>Jules (😐, loved Green Bowl)</dd>
          </div>
        </dl>

        <div className="rule-dashed my-4" />

        <blockquote className="font-sans text-[0.9375rem] leading-snug">
          &ldquo;Pho Saigon is the only spot inside everyone&rsquo;s budget that nobody minds, and
          three of you loved it.&rdquo;
        </blockquote>
      </div>
      <figcaption className="mt-4 text-center text-xs font-medium tracking-wide text-muted uppercase">
        Example receipt
      </figcaption>
      <span
        aria-hidden="true"
        className="absolute -top-3 -right-2 rotate-12 rounded-md border-2 border-accent px-2 py-0.5 font-mono text-xs font-bold tracking-[0.2em] text-accent-ink uppercase sm:-right-5"
      >
        Fair
      </span>
    </figure>
  );
}
