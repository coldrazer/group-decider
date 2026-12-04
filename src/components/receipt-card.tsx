import type { ReceiptData } from '@/lib/receipt';

import { LocalTime } from './local-time';

/** Long winners get a smaller size so the card never runs out of room. */
const nameLength = (name: string) =>
  name.length <= 14 ? 'short' : name.length <= 26 ? 'medium' : 'long';

/**
 * The Fairness Receipt, 1080×1350 at export size and the same proportions at any width
 * (src/styles/receipt.css). Pure presentation: the page shows it, the PNG export renders
 * a second copy at full size, and the link preview draws its own version from the same
 * ReceiptData.
 */
export function ReceiptCard({ receipt, headingId }: { receipt: ReceiptData; headingId?: string }) {
  return (
    <article className="receipt-card" aria-labelledby={headingId} data-testid="receipt-card">
      <div className="receipt-paper">
        <div className="rc-brand">
          <span className="rc-brand-mark">
            <svg aria-hidden="true" viewBox="0 0 64 64">
              <rect width="64" height="64" rx="16" fill="var(--receipt-ink)" />
              <path
                d="M20 33.5l8 8 16-18"
                fill="none"
                stroke="var(--receipt-paper)"
                strokeWidth="7"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            Group Decider
          </span>
          <span className="rc-label">
            #{receipt.slug.toUpperCase()} · <LocalTime iso={receipt.decidedAt} show="day" />
          </span>
        </div>

        <h2 id={headingId} className="rc-heading">
          Fairness receipt
        </h2>

        <div className="rc-sep">
          <hr className="rc-rule" />
        </div>

        <p className="rc-title" title={receipt.title}>
          {receipt.title}
        </p>
        <p className="rc-people">
          {receipt.people} {receipt.people === 1 ? 'person' : 'people'} voted
        </p>

        <div className="rc-sep">
          <hr className="rc-rule" />
        </div>

        <p className="rc-label">
          <span aria-hidden="true">🏆 </span>Winner
        </p>
        <p className="rc-winner" data-length={nameLength(receipt.winner)}>
          {receipt.winner}
        </p>
        {receipt.nobodyHatesIt && (
          <p>
            <span className="rc-badge">Nobody hates it 💚</span>
          </p>
        )}

        <div className="rc-sep">
          <hr className="rc-rule" />
        </div>

        <p className="rc-label">Ruled out</p>
        {receipt.ruledOut.length === 0 ? (
          <p className="rc-lines">Nothing. Every option fit everyone&rsquo;s limits.</p>
        ) : (
          <ul className="rc-lines">
            {receipt.ruledOut.map((line) => (
              <li key={line.name} className="rc-line">
                <span aria-hidden="true">{line.icon}</span>
                <span className="rc-line-name">{line.name}</span>
                <span aria-hidden="true" className="rc-line-leader" />
                <span className="rc-line-why">{line.why}</span>
              </li>
            ))}
            {receipt.moreRuledOut > 0 && (
              <li className="rc-line rc-line-why">+{receipt.moreRuledOut} more</li>
            )}
          </ul>
        )}

        <div className="rc-sep">
          <hr className="rc-rule" />
        </div>

        <div className="rc-facts">
          <p>
            <span aria-hidden="true">🙏 </span>MVP compromiser:{' '}
            {receipt.mvp ?? 'nobody had to give ground'}
          </p>
          {receipt.decidedIn && (
            <p>
              <span aria-hidden="true">⏱️ </span>Decided in {receipt.decidedIn}
            </p>
          )}
        </div>

        <div className="rc-footer">
          <p className="rc-cta">Start yours → {receipt.origin}</p>
          <span aria-hidden="true" className="rc-barcode" />
        </div>
      </div>
    </article>
  );
}
