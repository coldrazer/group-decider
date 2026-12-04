import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { defined } from '@/lib/defined';

import { dark, light } from './tokens';

const css = readFileSync(path.join(import.meta.dirname, 'tokens.css'), 'utf8');

/** `--name: #hex;` declarations in the first `:root { … }` after `from`. */
function declarations(from: number): Record<string, string> {
  const start = css.indexOf(':root', from);
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start));
  return Object.fromEntries(
    [...body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/gi)].map(([, name, value = '']) => [
      name,
      value.toLowerCase(),
    ]),
  );
}

const lightCss = declarations(0);
const darkCss = declarations(css.indexOf('prefers-color-scheme: dark'));

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const channel = parseInt(hex.slice(at, at + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast ratio. */
export function contrast(a: string, b: string) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

type Scheme = Record<string, string>;
const schemes: [string, Scheme][] = [
  ['light', light],
  ['dark', { ...light, ...dark }],
];

// Text on the backgrounds it actually appears on: WCAG AA, 4.5:1.
const TEXT_PAIRS: [string, string][] = [
  ['ink', 'canvas'],
  ['ink', 'surface'],
  ['ink', 'surface-sunken'],
  ['muted', 'canvas'],
  ['muted', 'surface'],
  ['muted', 'surface-sunken'],
  ['on-accent', 'accent'],
  ['on-accent', 'accent-hover'],
  ['accent-ink', 'canvas'],
  ['accent-ink', 'surface'],
  ['accent-ink', 'accent-soft'],
  ['ink', 'accent-soft'],
  ['muted', 'accent-soft'],
  ['success-ink', 'surface'],
  ['success-ink', 'canvas'],
  ['success-ink', 'success-soft'],
  ['ink', 'success-soft'],
  ['danger-ink', 'surface'],
  ['danger-ink', 'canvas'],
  ['danger-ink', 'danger-soft'],
  ['veto-ink', 'veto-soft'],
  ['ink', 'veto-soft'],
  ['muted', 'veto-soft'],
  ['warn-ink', 'warn-soft'],
  ['ink', 'warn-soft'],
  ['canvas', 'ink'],
  ['ink', 'avatar-1'],
  ['ink', 'avatar-2'],
  ['ink', 'avatar-3'],
  ['ink', 'avatar-4'],
  ['ink', 'avatar-5'],
  ['receipt-ink', 'receipt-paper'],
  ['receipt-muted', 'receipt-paper'],
  ['receipt-accent', 'receipt-paper'],
  ['receipt-success', 'receipt-paper'],
  ['receipt-success', 'receipt-success-soft'],
  ['receipt-ink', 'receipt-backdrop'],
];

// Control borders and focus rings: WCAG 1.4.11, 3:1.
const UI_PAIRS: [string, string][] = [
  ['line-strong', 'surface'],
  ['line-strong', 'canvas'],
  ['focus', 'canvas'],
  ['focus', 'surface'],
  ['focus', 'accent-soft'],
  ['veto', 'veto-soft'],
  ['success', 'surface'],
  ['accent-ink', 'surface-sunken'],
];

describe('design tokens', () => {
  it('tokens.ts mirrors tokens.css, both schemes', () => {
    expect(lightCss).toEqual(light);
    expect(darkCss).toEqual(dark);
  });

  it('every colour token has a Tailwind utility', () => {
    for (const name of Object.keys(light)) {
      if (name.startsWith('receipt-')) continue; // the receipt's stylesheet uses the variables
      expect(css).toContain(`--color-${name}: var(--${name});`);
    }
  });

  for (const [scheme, colors] of schemes) {
    it(`${scheme}: text pairs meet 4.5:1`, () => {
      const failing = TEXT_PAIRS.map(([fg, bg]) => ({
        pair: `${fg} on ${bg}`,
        ratio: Number(contrast(defined(colors[fg], fg), defined(colors[bg], bg)).toFixed(2)),
      })).filter(({ ratio }) => ratio < 4.5);
      expect(failing).toEqual([]);
    });

    it(`${scheme}: control borders and focus rings meet 3:1`, () => {
      const failing = UI_PAIRS.map(([fg, bg]) => ({
        pair: `${fg} on ${bg}`,
        ratio: Number(contrast(defined(colors[fg], fg), defined(colors[bg], bg)).toFixed(2)),
      })).filter(({ ratio }) => ratio < 3);
      expect(failing).toEqual([]);
    });
  }
});

// ── No hard-coded colours outside the tokens ────────────────────────────────────

const SRC = path.resolve(import.meta.dirname, '..');
const ALLOWED = new Set([
  path.join(SRC, 'styles', 'tokens.css'),
  path.join(SRC, 'styles', 'tokens.ts'),
]);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) return entry === 'generated' ? [] : sourceFiles(full);
    return /\.(tsx?|css)$/.test(entry) && !entry.endsWith('.test.ts') ? [full] : [];
  });
}

const RAW_COLOR = [
  // #abc, #abcd, #aabbcc, #aabbccdd (not "&#8217;" entities or "#main" anchors)
  /(?<![\w&])#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})(?![\w-])/i,
  // rgb(12 …), hsl(…), oklch(…) with literal numbers; rgb(var(--shadow-rgb) / …) is fine
  /\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\(\s*[\d.]/i,
  // Tailwind's default palette and white/black (removed from the theme anyway)
  /\b(?:bg|text|border|fill|stroke|ring|outline|from|to|via|decoration|divide|shadow|caret|accent)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/,
  // Named colours in inline styles
  /\b(?:color|background(?:Color)?|fill|stroke|borderColor)\s*:\s*['"](?:white|black|red|green|blue|orange|yellow|gray|grey|pink|purple)['"]/,
];

describe('no hard-coded colours', () => {
  it('only src/styles/tokens.{css,ts} contain raw colour values', () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(SRC)) {
      if (ALLOWED.has(file)) continue;
      readFileSync(file, 'utf8')
        .split('\n')
        .forEach((line, index) => {
          if (RAW_COLOR.some((pattern) => pattern.test(line))) {
            offenders.push(`${path.relative(SRC, file)}:${index + 1}: ${line.trim()}`);
          }
        });
    }
    expect(offenders).toEqual([]);
  });

  it('the checker catches what it should', () => {
    const caught = (line: string) => RAW_COLOR.some((pattern) => pattern.test(line));
    expect(caught("className='text-[#ff0000]'")).toBe(true);
    expect(caught('color: rgb(255 0 0)')).toBe(true);
    expect(caught('className="bg-red-500"')).toBe(true);
    expect(caught('className="text-white"')).toBe(true);
    expect(caught("style={{ color: 'white' }}")).toBe(true);
    expect(caught('href="#main"')).toBe(false);
    expect(caught('href="/#how-its-fair"')).toBe(false);
    expect(caught('box-shadow: 0 1px rgb(var(--shadow-rgb) / 0.1)')).toBe(false);
    expect(caught('&#8217;')).toBe(false);
  });
});
