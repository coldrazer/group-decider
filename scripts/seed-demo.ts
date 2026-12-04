/**
 * npm run demo:seed [-- --url http://localhost:3000] [--decide]
 *
 * Creates "Friday dinner" through the running app's API, with five voters who have
 * already voted, and prints the links. Sushi Zen gets three 👍 and two 👎, Pho Saigon
 * only 😐 and 👍, Alex vetoes the steakhouse and Jordan caps their budget at $$.
 * Press Decide (or pass --decide) and Pho Saigon beats Sushi Zen.
 */
import { DEMO_DECISION, demoBallots } from './lib/demo-election';
import { DemoClient, DemoError, baseUrlFrom, parseArgs } from './lib/demo-client';

async function main() {
  const args = parseArgs(process.argv.slice(2), { url: 'value', decide: 'flag' });
  const client = new DemoClient(baseUrlFrom(args.url));

  const { view, hostToken } = await client.create(DEMO_DECISION);
  const { slug } = view;
  const ids = Object.fromEntries(view.options.map((option) => [option.name, option.id]));
  const ballots = demoBallots(ids);
  for (const ballot of ballots) await client.ballot(slug, ballot);

  const link = `${client.baseUrl}/d/${slug}`;
  console.log(
    `Created "${view.title}" with ${view.options.length} options and ${ballots.length} voters.\n`,
  );
  console.log(`Voter link   ${link}`);
  console.log(`Host link    ${link}   (same page; the host cookie makes it the host's)\n`);
  console.log('To open it as the host in your browser, add this cookie for that site');
  console.log('(DevTools → Application → Cookies; it is httpOnly, so scripts cannot set it):');
  console.log(`  Name   gd_host_${slug}`);
  console.log(`  Value  ${hostToken}`);
  console.log('  Path   /\n');
  console.log(`Dashboard    ${client.baseUrl}/dashboard?host=${hostToken}\n`);

  if (args.decide) {
    const decided = (await client.decide(slug, hostToken)).result;
    if (!decided) throw new DemoError('The decision was made but returned no result.');
    console.log(`Decided: ${decided.winner.name} beats ${decided.runnerUp?.name ?? 'the rest'}.`);
    console.log(decided.explanation);
  } else {
    console.log('Open the host link and press Decide, or re-run with --decide.');
  }
}

main().catch((error: unknown) => {
  console.error(`✗ ${error instanceof DemoError ? error.message : error}`);
  process.exit(1);
});
