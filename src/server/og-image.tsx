import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { ImageResponse } from 'next/og';

import { getDb } from '@/lib/db';
import { plural } from '@/lib/format';
import { receiptData } from '@/lib/receipt';
import { light as color } from '@/styles/tokens';

import { getDecisionView } from './decisions';
import { publicOrigin } from './origin';

/**
 * The link-preview image for a decision (1200×630, what chat apps and social sites
 * show for a pasted link): the winner with its receipt facts once decided, or the
 * invitation while voting is open. Drawn with next/og, which can't read CSS variables,
 * so colours come from src/styles/tokens.ts (kept equal to tokens.css by a test). No
 * emoji: next/og would have to fetch emoji images from the network to draw them.
 */

export const OG_SIZE = { width: 1200, height: 630 };

const FONT_DIR = path.join(process.cwd(), 'node_modules/@fontsource/bricolage-grotesque/files');
let fonts: ReturnType<typeof loadFonts> | null = null;
function loadFonts() {
  return Promise.all(
    ([400, 700, 800] as const).map(async (weight) => ({
      name: 'Bricolage Grotesque',
      data: await readFile(path.join(FONT_DIR, `bricolage-grotesque-latin-${weight}-normal.woff`)),
      weight,
      style: 'normal' as const,
    })),
  );
}

const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

function Mark() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 30, fontWeight: 800 }}>
      <svg width="44" height="44" viewBox="0 0 64 64">
        <rect width="64" height="64" rx="16" fill={color.ink} />
        <path
          d="M20 33.5l8 8 16-18"
          fill="none"
          stroke={color.accent}
          strokeWidth="7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      Group Decider
    </div>
  );
}

function Pill({ children, tone }: { children: string; tone: 'success' | 'accent' | 'plain' }) {
  const palette = {
    success: { background: color['success-soft'], color: color['success-ink'] },
    accent: { background: color['accent-soft'], color: color['accent-ink'] },
    plain: { background: color.surface, color: color.ink },
  }[tone];
  return (
    <div
      style={{
        display: 'flex',
        padding: '10px 24px',
        borderRadius: 999,
        fontSize: 28,
        fontWeight: 700,
        ...palette,
      }}
    >
      {children}
    </div>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '56px 64px',
        background: color.canvas,
        backgroundImage: `radial-gradient(circle at 92% 10%, ${color['receipt-backdrop']} 0, ${color.canvas} 45%)`,
        color: color.ink,
        fontFamily: 'Bricolage Grotesque',
      }}
    >
      {children}
    </div>
  );
}

export async function decisionImage(slug: string): Promise<ImageResponse> {
  fonts ??= loadFonts();
  const [decision, origin] = await Promise.all([getDecisionView(getDb(), slug), publicOrigin()]);
  const options = { ...OG_SIZE, fonts: await fonts };

  if (!decision) {
    return new ImageResponse(
      <Frame>
        <Mark />
        <div style={{ display: 'flex', fontSize: 72, fontWeight: 800 }}>Settle it in a minute.</div>
        <div style={{ display: 'flex', fontSize: 30, color: color.muted }}>{origin.host}</div>
      </Frame>,
      options,
    );
  }

  if (!decision.result) {
    return new ImageResponse(
      <Frame>
        <Mark />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div
            style={{ display: 'flex', fontSize: 34, fontWeight: 700, color: color['accent-ink'] }}
          >
            Help us pick
          </div>
          <div
            style={{
              display: 'flex',
              fontSize: 84,
              fontWeight: 800,
              lineHeight: 1.02,
              letterSpacing: -2,
            }}
          >
            {clip(decision.title, 34)}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 10 }}>
            {decision.options.slice(0, 4).map((option) => (
              <Pill key={option.id} tone="plain">
                {clip(option.name, 22)}
              </Pill>
            ))}
            {decision.options.length > 4 && (
              <Pill tone="plain">{`+${decision.options.length - 4}`}</Pill>
            )}
          </div>
        </div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: 28,
            color: color.muted,
          }}
        >
          <span>
            {plural(decision.voters.length, 'vote')} so far · rate them in 20 seconds, no account
          </span>
          <span style={{ color: color['accent-ink'], fontWeight: 700 }}>Vote →</span>
        </div>
      </Frame>,
      options,
    );
  }

  const receipt = receiptData(decision.result, {
    firstVoteAt: decision.firstVoteAt,
    origin: origin.origin,
  });
  return new ImageResponse(
    <Frame>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Mark />
        <div
          style={{
            display: 'flex',
            fontSize: 24,
            fontWeight: 700,
            letterSpacing: 6,
            color: color.muted,
          }}
        >
          FAIRNESS RECEIPT
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', fontSize: 34, fontWeight: 700, color: color.muted }}>
          {clip(receipt.title, 48)}
        </div>
        <div
          style={{
            display: 'flex',
            fontSize: 104,
            fontWeight: 800,
            lineHeight: 1,
            letterSpacing: -3,
          }}
        >
          {clip(receipt.winner, 22)}
        </div>
        <div style={{ display: 'flex', gap: 12, marginTop: 18 }}>
          {receipt.nobodyHatesIt && <Pill tone="success">Nobody hates it</Pill>}
          <Pill tone="plain">{plural(receipt.people, 'person', 'people')}</Pill>
          {receipt.decidedIn && <Pill tone="accent">{`Decided in ${receipt.decidedIn}`}</Pill>}
        </div>
      </div>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          fontSize: 28,
          color: color.muted,
        }}
      >
        <span>
          {receipt.mvp ? `MVP compromiser: ${clip(receipt.mvp, 24)}` : 'Nobody had to give ground'}
        </span>
        <span
          style={{ color: color['accent-ink'], fontWeight: 700 }}
        >{`Start yours → ${receipt.origin}`}</span>
      </div>
    </Frame>,
    options,
  );
}
