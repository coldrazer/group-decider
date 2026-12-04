import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import { generateToken, hashToken } from '@/lib/tokens';
import { freezeResult } from '@/server/writes';

/**
 * Demo data: three food decisions that exercise every page.
 *
 *   friday27  "Friday dinner"        open, 2 voters (one veto)
 *   thursday  "Team lunch Thursday"  open, nobody has voted yet
 *   brunch42  "Saturday brunch"      decided by the engine, with receipt activity
 *
 * All three are hosted by SEED_HOST_TOKEN, so /dashboard?host=<SEED_HOST_TOKEN> lists
 * them. Re-running replaces these three decisions and leaves everything else alone.
 */

/** Development only and deliberately public, like the dev TOKEN_PEPPER. */
export const SEED_HOST_TOKEN = 'seed-host-token-dev-only-not-a-secret-00000';
export const SEED_SLUGS = ['friday27', 'thursday', 'brunch42'] as const;

type SeedOption = { name: string; priceTier: number | null; tags: string[] };
type SeedVoter = {
  name: string;
  maxPrice: number | null;
  dietary: string[];
  note?: string;
  /** option name → -1 | 0 | 1 */
  votes: Record<string, -1 | 0 | 1>;
  veto?: string;
  minutesAfterCreate: number;
};
type SeedDecision = {
  slug: (typeof SEED_SLUGS)[number];
  title: string;
  context: string;
  createdMinutesAgo: number;
  deadlineInMinutes: number | null;
  options: SeedOption[];
  voters: SeedVoter[];
};

const fridayDinner: SeedDecision = {
  slug: 'friday27',
  title: 'Friday dinner',
  context: 'After work near the office. Table for 6 around 7:30.',
  createdMinutesAgo: 95,
  deadlineInMinutes: 60 * 26,
  options: [
    { name: 'Pho Saigon', priceTier: 1, tags: ['vietnamese', 'noodles', 'gf-options'] },
    {
      name: 'Taco Loco',
      priceTier: 1,
      tags: ['mexican', 'veg-options', 'vegan-options', 'gf-options'],
    },
    { name: 'Ember Steakhouse', priceTier: 4, tags: ['steakhouse', 'bbq'] },
    {
      name: 'Green Bowl',
      priceTier: 2,
      tags: ['salads', 'veg-options', 'vegan-options', 'gf-options'],
    },
    { name: 'Sakura Ramen', priceTier: 2, tags: ['japanese', 'noodles'] },
  ],
  voters: [
    {
      name: 'Maya',
      maxPrice: 2,
      dietary: ['vegetarian'],
      note: 'Need to leave by 9.',
      votes: {
        'Pho Saigon': 0,
        'Taco Loco': 1,
        'Ember Steakhouse': -1,
        'Green Bowl': 1,
        'Sakura Ramen': 0,
      },
      minutesAfterCreate: 12,
    },
    {
      name: 'Sam',
      maxPrice: null,
      dietary: [],
      votes: {
        'Pho Saigon': 1,
        'Taco Loco': 0,
        'Ember Steakhouse': 1,
        'Green Bowl': -1,
        'Sakura Ramen': 1,
      },
      veto: 'Green Bowl',
      minutesAfterCreate: 31,
    },
  ],
};

const teamLunch: SeedDecision = {
  slug: 'thursday',
  title: 'Team lunch Thursday',
  context: 'Design team lunch, back at our desks by 1:30.',
  createdMinutesAgo: 20,
  deadlineInMinutes: null,
  options: [
    { name: "Nonna's Pizza", priceTier: 2, tags: ['italian', 'pizza', 'veg-options'] },
    { name: 'Shawarma King', priceTier: 1, tags: ['middle-eastern', 'halal'] },
    { name: 'Sushi Go Round', priceTier: 3, tags: ['japanese', 'seafood', 'gf-options'] },
    {
      name: 'Curry Leaf',
      priceTier: 2,
      tags: ['indian', 'veg-options', 'vegan-options', 'halal'],
    },
  ],
  voters: [],
};

const saturdayBrunch: SeedDecision = {
  slug: 'brunch42',
  title: 'Saturday brunch',
  context: "Priya's birthday brunch, 8 people, 11am.",
  createdMinutesAgo: 60 * 50,
  deadlineInMinutes: null,
  options: [
    { name: 'Sunny Side Café', priceTier: 2, tags: ['brunch', 'veg-options', 'gf-options'] },
    { name: 'The Waffle Window', priceTier: 1, tags: ['brunch', 'bakery', 'veg-options'] },
    { name: 'Harbor Oyster Bar', priceTier: 4, tags: ['seafood', 'gf-options'] },
    {
      name: 'Bloom Kitchen',
      priceTier: 2,
      tags: ['brunch', 'veg-options', 'vegan-options', 'gf-options'],
    },
  ],
  voters: [
    {
      name: 'Priya',
      maxPrice: 3,
      dietary: ['vegetarian'],
      note: 'Somewhere with outdoor seating would be lovely!',
      votes: {
        'Sunny Side Café': 1,
        'The Waffle Window': 1,
        'Harbor Oyster Bar': -1,
        'Bloom Kitchen': 0,
      },
      minutesAfterCreate: 8,
    },
    {
      name: 'Jules',
      maxPrice: 2,
      dietary: ['gluten-free'],
      votes: {
        'Sunny Side Café': 0,
        'The Waffle Window': -1,
        'Harbor Oyster Bar': 1,
        'Bloom Kitchen': 1,
      },
      veto: 'The Waffle Window',
      minutesAfterCreate: 15,
    },
    {
      name: 'Theo',
      maxPrice: null,
      dietary: [],
      votes: {
        'Sunny Side Café': 1,
        'The Waffle Window': 1,
        'Harbor Oyster Bar': 1,
        'Bloom Kitchen': 1,
      },
      minutesAfterCreate: 22,
    },
    {
      name: 'Ana',
      maxPrice: 2,
      dietary: [],
      votes: {
        'Sunny Side Café': 0,
        'The Waffle Window': 1,
        'Harbor Oyster Bar': 0,
        'Bloom Kitchen': 1,
      },
      minutesAfterCreate: 34,
    },
  ],
};

export type SeedSummary = { slug: string; title: string; status: string; voters: number }[];

export async function seedDatabase(
  db: PrismaClient,
  { now = new Date() }: { now?: Date } = {},
): Promise<SeedSummary> {
  const at = (minutesFromNow: number) => new Date(now.getTime() + minutesFromNow * 60_000);
  const hostTokenHash = hashToken(SEED_HOST_TOKEN);

  return db.$transaction(async (tx) => {
    await tx.decision.deleteMany({ where: { slug: { in: [...SEED_SLUGS] } } });

    const summary: SeedSummary = [];
    for (const seed of [fridayDinner, teamLunch, saturdayBrunch]) {
      const decided = seed === saturdayBrunch;
      const createdAt = at(-seed.createdMinutesAgo);
      const voteTimes = seed.voters.map((voter) =>
        at(-seed.createdMinutesAgo + voter.minutesAfterCreate),
      );
      const decidedAt = decided ? at(-seed.createdMinutesAgo + 40) : null;

      const decision = await tx.decision.create({
        data: {
          slug: seed.slug,
          title: seed.title,
          category: 'food',
          context: seed.context,
          hostTokenHash,
          deadlineAt: seed.deadlineInMinutes === null ? null : at(seed.deadlineInMinutes),
          createdAt,
          firstVoteAt: voteTimes[0] ?? null,
          options: {
            create: seed.options.map((option, position) => ({
              ...option,
              position,
              addedBy: 'host',
              // A millisecond apart, as createDecision does: list order is the last tie-break.
              createdAt: new Date(createdAt.getTime() + position),
            })),
          },
        },
        include: { options: true },
      });

      const optionIds = new Map(decision.options.map((option) => [option.name, option.id]));
      const id = (name: string) => {
        const optionId = optionIds.get(name);
        if (!optionId) throw new Error(`Seed refers to unknown option "${name}"`);
        return optionId;
      };

      for (const [index, voter] of seed.voters.entries()) {
        await tx.voter.create({
          data: {
            decisionId: decision.id,
            displayName: voter.name,
            voterTokenHash: hashToken(generateToken()),
            maxPrice: voter.maxPrice,
            dietary: voter.dietary,
            note: voter.note ?? null,
            submittedAt: voteTimes[index],
            votes: {
              create: Object.entries(voter.votes).map(([name, value]) => ({
                optionId: id(name),
                value,
              })),
            },
            veto: voter.veto ? { create: { optionId: id(voter.veto) } } : undefined,
          },
        });
      }

      const events: Prisma.EventCreateManyInput[] = [
        { decisionId: decision.id, kind: 'decision_created', createdAt },
        ...voteTimes.map((createdAt) => ({
          decisionId: decision.id,
          kind: 'vote_submitted' as const,
          createdAt,
        })),
      ];

      if (decided && decidedAt) {
        // The real engine and template explanation, exactly as the host's Decide runs them.
        await freezeResult(tx, decision.id, decidedAt);
        const later = (minutes: number) => new Date(decidedAt.getTime() + minutes * 60_000);
        events.push(
          ...[2, 3, 5, 9, 30, 64].map((minutes) => ({
            decisionId: decision.id,
            kind: 'receipt_viewed' as const,
            createdAt: later(minutes),
          })),
          {
            decisionId: decision.id,
            kind: 'receipt_shared',
            meta: { channel: 'native_share' },
            createdAt: later(4),
          },
          {
            decisionId: decision.id,
            kind: 'receipt_shared',
            meta: { channel: 'copy' },
            createdAt: later(10),
          },
          { decisionId: decision.id, kind: 'receipt_downloaded', createdAt: later(6) },
          { decisionId: decision.id, kind: 'start_own_clicked', createdAt: later(31) },
        );
      }

      await tx.event.createMany({ data: events });
      summary.push({
        slug: seed.slug,
        title: seed.title,
        status: decided ? 'decided' : 'open',
        voters: seed.voters.length,
      });
    }
    return summary;
  });
}
