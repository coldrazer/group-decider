import { DashboardView, type DashboardDecision } from '@/contracts';
import type { EventKind, PrismaClient } from '@/generated/prisma/client';
import { hashToken, isTokenShaped } from '@/lib/tokens';

import { normalizeSlug, optionOrder, voterOrder } from './decisions';
import { HOST_COOKIE_PREFIX } from './identity';

/**
 * The host's dashboard: every decision this browser hosts, with its live panel.
 *
 * Which decisions: each `gd_host_{slug}` cookie is a claim on one decision. Its token is
 * hashed and must match *that* slug's stored hash, in SQL (hashes are never read back),
 * so a valid token under another decision's cookie name gets nothing. A host link's
 * token (`/dashboard?host=<token>`) carries no slug and matches by hash alone. The
 * matching ids are then the only ones queried.
 */

export type HostClaim = { slug: string | null; hash: string };

export function hostClaims(
  cookies: readonly { name: string; value: string }[],
  linkToken?: string | string[] | null,
): HostClaim[] {
  const claims: HostClaim[] = [];
  for (const { name, value } of cookies) {
    if (!name.startsWith(HOST_COOKIE_PREFIX) || !isTokenShaped(value)) continue;
    const slug = normalizeSlug(name.slice(HOST_COOKIE_PREFIX.length));
    if (slug) claims.push({ slug, hash: hashToken(value) });
  }
  if (typeof linkToken === 'string' && isTokenShaped(linkToken)) {
    claims.push({ slug: null, hash: hashToken(linkToken) });
  }
  return claims;
}

/** Ids of the decisions these claims really host. */
export async function hostedDecisionIds(db: PrismaClient, claims: HostClaim[]): Promise<string[]> {
  if (claims.length === 0) return [];
  const rows = await db.decision.findMany({
    where: {
      OR: claims.map(({ slug, hash }) =>
        slug ? { slug, hostTokenHash: hash } : { hostTokenHash: hash },
      ),
    },
    select: { id: true },
  });
  return rows.map((row) => row.id);
}

const ACTIVITY = {
  receipt_viewed: 'receiptViewed',
  receipt_shared: 'receiptShared',
  receipt_downloaded: 'receiptDownloaded',
  start_own_clicked: 'startOwnClicked',
} as const satisfies Partial<Record<EventKind, keyof DashboardDecision['activity']>>;

const browserOf = (meta: unknown) =>
  meta && typeof meta === 'object' && 'browser' in meta && typeof meta.browser === 'string'
    ? meta.browser
    : null;

export async function getDashboard(
  db: PrismaClient,
  claims: HostClaim[],
  { now = new Date() }: { now?: Date } = {},
): Promise<DashboardView> {
  const ids = await hostedDecisionIds(db, claims);
  if (ids.length === 0) return DashboardView.parse({ decisions: [], now: now.toISOString() });

  const rows = await db.decision.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      slug: true,
      title: true,
      category: true,
      status: true,
      createdAt: true,
      deadlineAt: true,
      decidedAt: true,
      options: { select: { id: true, name: true }, orderBy: optionOrder },
      voters: {
        select: { id: true, displayName: true, submittedAt: true, note: true },
        orderBy: voterOrder,
      },
      result: { select: { winnerOptionId: true, nobodyHatesIt: true } },
    },
  });

  // Ballots are read only for decided decisions: an open one's votes never leave the database.
  const decidedIds = rows.filter((row) => row.status === 'decided').map((row) => row.id);
  const [votes, vetoes, events, counts] = await Promise.all([
    decidedIds.length
      ? db.vote.findMany({
          where: { voter: { decisionId: { in: decidedIds } } },
          select: { optionId: true, value: true },
        })
      : [],
    decidedIds.length
      ? db.veto.findMany({
          where: { voter: { decisionId: { in: decidedIds } } },
          select: { optionId: true },
        })
      : [],
    db.event.findMany({
      where: { decisionId: { in: ids }, kind: { in: ['ballot_opened', 'decision_created'] } },
      select: { decisionId: true, kind: true, meta: true },
    }),
    db.event.groupBy({
      by: ['decisionId', 'kind'],
      where: { decisionId: { in: ids }, kind: { in: Object.keys(ACTIVITY) as EventKind[] } },
      _count: { _all: true },
    }),
  ]);

  const decisions = rows.map((row): DashboardDecision => {
    const creator = events.find(
      (event) => event.decisionId === row.id && event.kind === 'decision_created',
    );
    const hostBrowser = browserOf(creator?.meta);
    const openedBy = new Set(
      events
        .filter((event) => event.decisionId === row.id && event.kind === 'ballot_opened')
        .map((event) => browserOf(event.meta))
        .filter((browser) => browser && browser !== hostBrowser),
    );

    const activity = {
      receiptViewed: 0,
      receiptShared: 0,
      receiptDownloaded: 0,
      startOwnClicked: 0,
    };
    for (const count of counts) {
      const key = ACTIVITY[count.kind as keyof typeof ACTIVITY];
      if (count.decisionId === row.id && key) activity[key] = count._count._all;
    }

    const decided = row.status === 'decided';
    const { result } = row;
    const winner =
      decided && result
        ? row.options.find((option) => option.id === result.winnerOptionId)
        : undefined;
    const tally = decided
      ? row.options.map((option) => {
          const mine = votes.filter((vote) => vote.optionId === option.id);
          const up = mine.filter((vote) => vote.value === 1).length;
          const down = mine.filter((vote) => vote.value === -1).length;
          return {
            optionId: option.id,
            name: option.name,
            up,
            down,
            meh: row.voters.length - up - down,
            vetoes: vetoes.filter((veto) => veto.optionId === option.id).length,
          };
        })
      : null;

    return {
      slug: row.slug,
      title: row.title,
      category: row.category,
      status: row.status,
      createdAt: row.createdAt.toISOString(),
      deadlineAt: row.deadlineAt?.toISOString() ?? null,
      decidedAt: row.decidedAt?.toISOString() ?? null,
      optionCount: row.options.length,
      voters: row.voters.map((voter) => ({
        id: voter.id,
        displayName: voter.displayName,
        submittedAt: voter.submittedAt.toISOString(),
        note: voter.note,
      })),
      joined: Math.max(openedBy.size, row.voters.length),
      winner: winner && result ? { name: winner.name, nobodyHatesIt: result.nobodyHatesIt } : null,
      tally,
      activity,
    };
  });

  // Open first (they need the host), then everything else; newest first within each.
  decisions.sort(
    (a, b) =>
      Number(b.status === 'open') - Number(a.status === 'open') ||
      b.createdAt.localeCompare(a.createdAt) ||
      a.slug.localeCompare(b.slug),
  );
  return DashboardView.parse({ decisions, now: now.toISOString() });
}
