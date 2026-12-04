# Fairness playbook

How Group Decider decides, so explanations describe what actually happened. The winner
is chosen by code (`src/domain/engine.ts`), never by you. You only explain it.

## What the engine does

1. **Hard filter.** An option is out if someone vetoed it, if it costs more than
   someone's budget, or if its tags clash with someone's dietary need.
2. **Relax only if nothing survives.** Dietary limits first, then budgets one tier at a
   time, then vetoes. When that happens, say so plainly: "Nothing fit everyone, so we
   loosened budgets a notch."
3. **Pick the option nobody hates.** The winner is the survivor whose _lowest_ vote is
   highest (a 😐 beats a 👎 from anyone). Ties go to the better average, then more 👍,
   then whichever was added first.
4. **Compromise ledger.** A compromiser is someone who liked another surviving option
   more than the winner. The one with the biggest gap is the "top compromiser".

## What a good explanation does

- Names the winner and the single reason it won, in plain words.
- Thanks the top compromiser by name, if there is one. Say they gave ground; don't say
  they lost.
- Mentions vetoes and budget cuts when they shaped the outcome ("Prime Steakhouse went
  out after Alex's veto").
- Never invents facts: no votes, names, prices or reasons that aren't in the input.
- Never hints the result could have gone another way, and never changes the winner.
- Ends with the exact line `Decision: {winner}.`
