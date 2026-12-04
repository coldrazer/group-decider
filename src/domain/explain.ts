import type { EliminationReason, EngineResult, OptionScore, Rule } from './engine';

/**
 * The template explanation: a few plain sentences from the engine's result, stored with
 * `explanation_source = 'template'`. It's what every result gets until the AI writer
 * exists, and the fallback when AI is unavailable after that.
 *
 *   "Nobody rated Bloom Kitchen or Sunny Side Café 👎, but Bloom Kitchen got more 👍.
 *    2 options were ruled out by a veto, budgets and dietary needs. Priya would have
 *    preferred Sunny Side Café. Decision: Bloom Kitchen."
 *
 * Pure like the engine: same result in, same words out.
 */

export const MAX_EXPLANATION_WORDS = 70;

export function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

/**
 * At most 70 words, always ending "Decision: {winner}.". Sentences go in order of
 * importance (why it won, what was relaxed, what was ruled out, who gave ground), and
 * one that would run past the limit is left out. Option names are capped at 60
 * characters, so the closing line alone always fits.
 */
export function explain(result: EngineResult): string {
  const closing = `Decision: ${result.winner.name}.`;
  const kept: string[] = [];
  for (const sentence of [
    whyItWon(result),
    relaxed(result),
    ruledOut(result),
    gaveGround(result),
  ]) {
    if (sentence === null) continue;
    if (countWords([...kept, sentence, closing].join(' ')) <= MAX_EXPLANATION_WORDS) {
      kept.push(sentence);
    }
  }
  return [...kept, closing].join(' ');
}

/** The rule that separated the winner from the runner-up, in the engine's order. */
function whyItWon({ winner: w, runnerUp: r, eliminated }: EngineResult): string {
  if (r === null) {
    return eliminated.length > 0
      ? `${w.name} was the only option left after everyone's limits.`
      : `${w.name} was the only option on the list.`;
  }
  if (w.min > r.min) {
    const lead = w.min === 1 ? `Everyone rated ${w.name} 👍` : `Nobody rated ${w.name} 👎`;
    return `${lead}, while ${r.name} got a ${r.min === 0 ? '😐' : '👎'}.`;
  }
  // Same lowest vote from here on. If it's 😐 nobody voted 👎, so a better average
  // means more 👍. If it's 👍 everyone loved both and only the list order is left.
  if (w.mean > r.mean) {
    return w.min === 0
      ? `Nobody rated ${w.name} or ${r.name} 👎, but ${w.name} got more 👍.`
      : `${w.name} and ${r.name} both got a 👎 from someone, but ${w.name} had the better votes overall.`;
  }
  if (w.ups > r.ups) {
    return `${w.name} and ${r.name} both got a 👎 from someone and tied overall, but ${w.name} got more 👍.`;
  }
  // Tied on every count: the engine picks the option added to the list first.
  return `${w.name} tied with ${r.name} on every vote and was added to the list first.`;
}

/** "Nothing passed everyone's limits, so dietary limits were set aside and …" */
function relaxed({ relaxations }: EngineResult): string | null {
  if (relaxations.length === 0) return null;
  const parts: string[] = [];
  if (relaxations.some(({ rule }) => rule === 'dietary')) {
    parts.push('dietary limits were set aside');
  }
  const raises = relaxations.filter(({ rule }) => rule === 'budget').length;
  if (raises > 0) parts.push(`budgets went up ${raises === 1 ? 'one tier' : `${raises} tiers`}`);
  if (relaxations.some(({ rule }) => rule === 'veto')) parts.push('vetoes were set aside');
  return `Nothing passed everyone's limits, so ${list(parts)}.`;
}

const RULE_WORDS: Record<Rule, [one: string, many: string]> = {
  veto: ['a veto', 'vetoes'],
  budget: ['a budget', 'budgets'],
  dietary: ['a dietary need', 'dietary needs'],
};

/** One knockout is named with its first reason; several are summed up by rule. */
function ruledOut({ eliminated }: EngineResult): string | null {
  const [first, ...rest] = eliminated;
  if (first === undefined) return null;
  if (rest.length === 0) {
    const reason = first.reasons[0] as EliminationReason; // the engine never records zero
    const more = first.reasons.length - 1;
    const extra = more > 0 ? ` (and ${more} more)` : '';
    return `${first.name} was out: ${lowerFirst(reason.text)}${extra}.`;
  }
  const reasons = eliminated.flatMap(({ reasons }) => reasons);
  const rules = (['veto', 'budget', 'dietary'] as const).flatMap((rule) => {
    const count = reasons.filter((reason) => reason.rule === rule).length;
    return count === 0 ? [] : [RULE_WORDS[rule][count === 1 ? 0 : 1]];
  });
  return `${eliminated.length} options were ruled out by ${list(rules)}.`;
}

/** The voter who gave the most ground, and how many others did. */
function gaveGround({ compromises, ranking }: EngineResult): string | null {
  const [most] = compromises;
  if (most === undefined) return null;
  const best = (ranking.find((score) => score.optionId === most.bestOptionId) as OptionScore).name;
  return compromises.length === 1
    ? `${most.voterName} would have preferred ${best}.`
    : `${compromises.length} people gave ground, most of all ${most.voterName}, who preferred ${best}.`;
}

function list(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1) as string}`;
}

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
