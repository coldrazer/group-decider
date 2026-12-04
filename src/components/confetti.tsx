'use client';

import { useEffect, useState } from 'react';

const COLORS = [
  'var(--accent)',
  'var(--success)',
  'var(--warn-ink)',
  'var(--avatar-4)',
  'var(--accent-soft)',
];
const PIECES = 70;

type Piece = {
  left: number;
  delay: number;
  duration: number;
  drift: number;
  spin: number;
  color: string;
  size: number;
  round: boolean;
};

/**
 * A short burst of confetti when the winner lands (after `delayMs`), then gone. Skipped
 * entirely for people who prefer reduced motion. Decorative: hidden from assistive tech
 * and never in the way of a tap.
 */
export function Confetti({ delayMs = 1200 }: { delayMs?: number }) {
  const [pieces, setPieces] = useState<Piece[]>([]);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const start = setTimeout(() => {
      setPieces(
        Array.from({ length: PIECES }, (_, index) => ({
          left: Math.random() * 100,
          delay: Math.random() * 250,
          duration: 1600 + Math.random() * 1400,
          drift: (Math.random() - 0.5) * 220,
          spin: 360 + Math.random() * 720,
          color: COLORS[index % COLORS.length] ?? 'var(--accent)',
          size: 6 + Math.random() * 7,
          round: Math.random() < 0.3,
        })),
      );
    }, delayMs);
    const stop = setTimeout(() => setPieces([]), delayMs + 3400);
    return () => {
      clearTimeout(start);
      clearTimeout(stop);
    };
  }, [delayMs]);

  if (pieces.length === 0) return null;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-40 overflow-hidden"
      data-testid="confetti"
    >
      {pieces.map((piece, index) => (
        <span
          key={index}
          className="absolute top-0 block"
          style={
            {
              left: `${piece.left}%`,
              width: piece.size,
              height: piece.round ? piece.size : piece.size * 0.45,
              borderRadius: piece.round ? '999px' : '2px',
              background: piece.color,
              '--drift': `${piece.drift}px`,
              '--spin': `${piece.spin}deg`,
              animation: `confetti-fall ${piece.duration}ms cubic-bezier(0.25, 0.6, 0.45, 1) ${piece.delay}ms both`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}
