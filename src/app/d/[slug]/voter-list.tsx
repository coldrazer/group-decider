import type { DecisionView } from '@/contracts';
import { VoterAvatars } from '@/components/ui/avatars';

/** Everyone who has submitted a ballot, first in first listed. Names only, until decided. */
export function VoterList({ voters }: { voters: DecisionView['voters'] }) {
  return (
    <div>
      <h2 id="voters" className="font-display text-xl font-bold">
        Who&rsquo;s voted ({voters.length})
      </h2>
      {voters.length === 0 ? (
        <p className="mt-2 text-muted" data-state="empty">
          Nobody yet. Share the link to get the first vote in.
        </p>
      ) : (
        <div className="mt-4">
          <VoterAvatars voters={voters} />
        </div>
      )}
    </div>
  );
}
