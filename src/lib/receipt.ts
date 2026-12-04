import type { ResultView, Rule } from '@/contracts';

import { decidedIn, displayOrigin } from './format';

/**
 * What the Fairness Receipt card shows, worked out once from the frozen result so the
 * page, the PNG export and the link preview all print the same thing.
 */

export const RULE_ICON: Record<Rule, string> = { veto: '🚫', budget: '💸', dietary: '🥗' };

/** The card is a fixed 1080×1350, so it lists this many ruled-out options and counts the rest. */
export const MAX_RULED_OUT_LINES = 3;

export type ReceiptData = {
  slug: string;
  title: string;
  people: number;
  /** When it was decided (ISO); the card shows the day in the viewer's time zone. */
  decidedAt: string;
  winner: string;
  nobodyHatesIt: boolean;
  ruledOut: { icon: string; name: string; why: string }[];
  moreRuledOut: number;
  /** The voter who gave the most ground for the winner, or null if nobody had to. */
  mvp: string | null;
  /** "42 sec", from the first ballot to Decide; null if unknown. */
  decidedIn: string | null;
  /** "decide.example.com", for "Start yours →". */
  origin: string;
  /** The receipt's own address, for sharing. */
  link: string;
};

export function receiptData(
  result: ResultView,
  { firstVoteAt, origin }: { firstVoteAt: string | null; origin: string },
): ReceiptData {
  const ruledOut = result.eliminated.map(({ option, reasons }) => {
    const [first] = reasons;
    return {
      icon: RULE_ICON[first.rule],
      name: option.name,
      why: reasons.length > 1 ? `${first.text} +${reasons.length - 1}` : first.text,
    };
  });
  return {
    slug: result.slug,
    title: result.title,
    people: result.voterCount,
    decidedAt: result.decidedAt,
    winner: result.winner.name,
    nobodyHatesIt: result.nobodyHatesIt,
    ruledOut: ruledOut.slice(0, MAX_RULED_OUT_LINES),
    moreRuledOut: Math.max(0, ruledOut.length - MAX_RULED_OUT_LINES),
    mvp: result.compromises[0]?.voterName ?? null,
    decidedIn: decidedIn(firstVoteAt, result.decidedAt),
    origin: displayOrigin(origin),
    link: `${origin.replace(/\/$/, '')}/d/${result.slug}/receipt`,
  };
}

/** "🏆 Pho Saigon won Friday dinner": the title of a shared result or receipt link. */
export const shareTitle = (receipt: Pick<ReceiptData, 'winner' | 'title'>) =>
  `🏆 ${receipt.winner} won ${receipt.title}`;

/** The line under it: "Nobody hates it 💚 · 5 people · decided in 42 sec". */
export function shareSummary(receipt: ReceiptData) {
  return [
    receipt.nobodyHatesIt ? 'Nobody hates it 💚' : 'The fairest pick',
    `${receipt.people} ${receipt.people === 1 ? 'person' : 'people'}`,
    receipt.decidedIn ? `decided in ${receipt.decidedIn}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * The slot-machine reel the result page spins before the winner lands: the options in
 * a shuffled order (seeded by the slug, so server and browser agree and a reload looks
 * the same), repeated to at least `minItems` so even two options spin a few times, and
 * ending on the winner.
 */
export function revealReel(names: string[], winner: string, seed: string, minItems = 10) {
  const others = names.filter((name) => name !== winner);
  const pool = others.length ? others : [winner];
  let state = 0;
  for (const char of seed) state = (state * 31 + char.charCodeAt(0)) >>> 0;
  const next = () => {
    state = (state * 1103515245 + 12345) >>> 0;
    return state / 2 ** 32;
  };
  const shuffled = [...pool];
  for (let at = shuffled.length - 1; at > 0; at--) {
    const swap = Math.floor(next() * (at + 1));
    const [a, b] = [shuffled[at], shuffled[swap]];
    if (a !== undefined && b !== undefined) [shuffled[at], shuffled[swap]] = [b, a];
  }
  const reel: string[] = [];
  while (reel.length < minItems - 1) reel.push(...shuffled);
  return [...reel.slice(0, Math.max(minItems - 1, shuffled.length)), winner];
}
