import { isDietary, type Dietary, type OwnBallot, type Rating } from '@/contracts';

/**
 * Pure helpers for the ballot form (src/app/d/[slug]/ballot-form.tsx): what counts as
 * an unsaved change, and how a failed optimistic save is rolled back.
 */

export type Votes = Record<string, Rating>;
export type Taps = { votes: Votes; veto: string | null };

export type BallotDraft = Taps & {
  name: string;
  maxPrice: number | null;
  dietary: Dietary[];
  note: string;
};

export function draftFrom(saved: OwnBallot | null): BallotDraft {
  return {
    name: saved?.displayName ?? '',
    votes: saved?.votes ?? {},
    veto: saved?.vetoOptionId ?? null,
    maxPrice: saved?.maxPrice ?? null,
    // Stored as plain text; a need the app no longer offers would make every save a 400.
    dietary: (saved?.dietary ?? []).filter(isDietary),
    note: saved?.note ?? '',
  };
}

const sameVotes = (a: Votes, b: Votes) =>
  Object.keys(a).length === Object.keys(b).length &&
  Object.entries(a).every(([id, value]) => b[id] === value);

const sameSet = (a: string[], b: string[]) =>
  a.length === b.length && a.every((entry) => b.includes(entry));

/** Whether the form differs from what the server last confirmed (compared as the API stores it). */
export function isDirty(draft: BallotDraft, saved: OwnBallot | null): boolean {
  if (!saved) return true;
  return (
    draft.name.trim() !== saved.displayName ||
    !sameVotes(draft.votes, saved.votes) ||
    draft.veto !== saved.vetoOptionId ||
    draft.maxPrice !== saved.maxPrice ||
    !sameSet(draft.dietary, saved.dietary) ||
    (draft.note.trim() || null) !== saved.note
  );
}

/**
 * After an optimistic save of `attempted` failed: put back the server's value for every
 * tap that save carried, unless the voter has tapped that option again since (then
 * their newer choice stands, and the next save carries it).
 */
export function rollbackTaps(current: Taps, attempted: Taps, saved: Taps): Taps {
  const votes: Votes = { ...current.votes };
  const ids = new Set([...Object.keys(attempted.votes), ...Object.keys(saved.votes)]);
  for (const id of ids) {
    if (attempted.votes[id] === saved.votes[id]) continue; // this save didn't change it
    if (current.votes[id] !== attempted.votes[id]) continue; // tapped again since
    if (saved.votes[id] === undefined) delete votes[id];
    else votes[id] = saved.votes[id];
  }
  const veto =
    attempted.veto !== saved.veto && current.veto === attempted.veto ? saved.veto : current.veto;
  return { votes, veto };
}

/** How many of these options the voter has rated (skipped ones count as 😐 anyway). */
export const ratedCount = (votes: Votes, optionIds: string[]) =>
  optionIds.filter((id) => votes[id] !== undefined).length;
