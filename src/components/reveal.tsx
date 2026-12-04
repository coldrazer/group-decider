import { revealReel } from '@/lib/receipt';

import { Confetti } from './confetti';
import { Truncate } from './ui/truncate';

/**
 * The winner reveal: a 1.2 s slot-machine spin through the options, then the winner
 * lands (with confetti). The spin is plain CSS (globals.css, .reveal-*), so it runs from
 * the first paint, before any JavaScript, and with reduced motion it simply isn't there:
 * the winner shows at once and there is no confetti. Screen readers only ever get the
 * winner's name; the reel is decorative.
 */
export function Reveal({
  names,
  winner,
  seed,
  headingId,
}: {
  names: string[];
  winner: string;
  seed: string;
  headingId: string;
}) {
  const reel = revealReel(names, winner, seed);
  return (
    <>
      <h2
        id={headingId}
        className="reveal-stage font-display text-4xl leading-[1.15] font-extrabold tracking-tight sm:text-5xl"
      >
        <span aria-hidden="true" className="reveal-window">
          <span
            className="reveal-reel"
            style={{ '--reel-steps': reel.length - 1 } as React.CSSProperties}
          >
            {reel.map((name, index) => (
              <span key={index}>{name}</span>
            ))}
          </span>
        </span>
        <span className="reveal-final min-w-0">
          <Truncate text={winner} className="mx-auto" />
        </span>
      </h2>
      <Confetti delayMs={1200} />
    </>
  );
}
