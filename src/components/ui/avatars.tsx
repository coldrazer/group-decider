import type { DecisionView } from '@/contracts';
import { initials } from '@/lib/format';

import { Truncate } from './truncate';

const TINTS = ['bg-avatar-1', 'bg-avatar-2', 'bg-avatar-3', 'bg-avatar-4', 'bg-avatar-5'];

/** The same voter always gets the same tint. */
function tint(id: string) {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return TINTS[hash % TINTS.length];
}

function Check() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="size-3">
      <path
        d="M3.5 8.5l3 3 6-7"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Who's voted, as a row of initials with a ✓ each. New voters pop in as the page's
 * polling finds them (React mounts their item, which starts its animation); people
 * already shown don't animate again.
 */
export function VoterAvatars({ voters }: { voters: DecisionView['voters'] }) {
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-4" aria-label={`${voters.length} voted`}>
      {voters.map((voter, index) => (
        <li
          key={voter.id}
          className="pop flex w-14 flex-col items-center gap-1.5"
          style={{ '--delay': `${Math.min(index, 8) * 40}ms` } as React.CSSProperties}
        >
          <span className="relative">
            <span
              aria-hidden="true"
              className={`grid size-12 place-items-center rounded-full font-display text-lg font-bold text-ink ring-2 ring-surface ${tint(voter.id)}`}
            >
              {initials(voter.displayName)}
            </span>
            <span
              aria-hidden="true"
              className="pop absolute -right-1 -bottom-1 grid size-5 place-items-center rounded-full bg-success text-surface ring-2 ring-surface"
              style={{ '--delay': '220ms' } as React.CSSProperties}
              data-testid="voted-check"
            >
              <Check />
            </span>
          </span>
          <Truncate
            text={voter.displayName}
            className="w-full text-center text-caption font-medium"
          />
          <span className="sr-only"> has voted</span>
        </li>
      ))}
    </ul>
  );
}
