/**
 * npm run demo:simulate -- --slug k7x2pqmz --voters 12 [--url http://localhost:3000] [--seed 7]
 *
 * Submits N realistic random ballots to an open decision through the running app's API.
 * Each one is a new voter, so a decision takes at most 30 in total. The same --seed
 * always makes the same crowd.
 */
import { LIMITS } from '@/contracts';

import { DemoClient, DemoError, baseUrlFrom, parseArgs } from './lib/demo-client';
import { randomBallots } from './lib/demo-election';

async function main() {
  const args = parseArgs(process.argv.slice(2), {
    slug: 'value',
    voters: 'value',
    url: 'value',
    seed: 'value',
  });
  const count = Number(args.voters);
  if (!args.slug || !Number.isInteger(count) || count < 1 || count > LIMITS.maxVoters) {
    throw new DemoError(
      `Usage: npm run demo:simulate -- --slug <slug> --voters <1-${LIMITS.maxVoters}> [--url <app url>] [--seed <number>]`,
    );
  }
  const seed = args.seed === undefined ? undefined : Number(args.seed);
  if (seed !== undefined && !Number.isInteger(seed))
    throw new DemoError('--seed must be a whole number.');

  const client = new DemoClient(baseUrlFrom(args.url));
  const decision = await client.get(args.slug);
  if (decision.status !== 'open') {
    throw new DemoError(`"${decision.title}" has already been decided; it takes no more ballots.`);
  }

  const ballots = randomBallots(decision.options, count, {
    seed,
    takenNames: decision.voters.map((voter) => voter.displayName),
  });
  let sent = 0;
  for (const ballot of ballots) {
    try {
      await client.ballot(decision.slug, ballot);
    } catch (error) {
      if (error instanceof DemoError && error.message.includes('too_many_voters')) break;
      throw error;
    }
    sent++;
    const vetoed = decision.options.find((option) => option.id === ballot.vetoOptionId);
    console.log(`  ${ballot.name}${vetoed ? ` (vetoes ${vetoed.name})` : ''}`);
  }

  const total = (await client.get(decision.slug)).voters.length;
  console.log(
    `Submitted ${sent} ballot${sent === 1 ? '' : 's'} to "${decision.title}"` +
      `${sent < count ? ` (it hit the ${LIMITS.maxVoters}-voter limit)` : ''}; it now has ${total} voters.`,
  );
  console.log(`${client.baseUrl}/d/${decision.slug}`);
}

main().catch((error: unknown) => {
  console.error(`✗ ${error instanceof DemoError ? error.message : error}`);
  process.exit(1);
});
