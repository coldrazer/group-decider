import type { Category, Rating } from '@/contracts';

export { tagLabel } from './option-tags';

export const priceLabel = (tier: number | null) => (tier ? '$'.repeat(tier) : 'price unknown');

export const ratingEmoji: Record<Rating, string> = { 1: '👍', 0: '😐', [-1]: '👎' };

export const categoryLabel: Record<Category, string> = {
  food: 'Food',
  activity: 'Activity',
  trip: 'Trip',
  custom: 'Other',
};

export const categoryEmoji: Record<Category, string> = {
  food: '🍜',
  activity: '🎳',
  trip: '🧳',
  custom: '✨',
};

/** An average vote between -1 and 1: "+0.75", "0.00", "-0.33". */
export const formatMean = (mean: number) => `${mean > 0 ? '+' : ''}${mean.toFixed(2)}`;

/**
 * "Dec 1, 2026, 8:00 PM" in `timeZone`. Pages render on the server, which doesn't know the
 * viewer's zone, so they start in UTC and say so ("… UTC"); `<LocalTime>` then switches
 * to the viewer's own zone in the browser.
 */
export function formatWhen(iso: string, timeZone = 'UTC') {
  const text = new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone,
  }).format(new Date(iso));
  return timeZone === 'UTC' ? `${text} UTC` : text;
}

/** "Dec 1, 2026" in `timeZone`. */
export const formatDay = (iso: string, timeZone = 'UTC') =>
  new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone }).format(new Date(iso));

export const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

/** "Alex Kim" → "AK", "maya" → "M", "  " → "?". */
export function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.slice(0, 2).map((word) => (Array.from(word)[0] ?? '').toUpperCase());
  return letters.join('') || '?';
}

/**
 * How long a decision took, from its first ballot to Decide: "42 sec" under 100
 * seconds, then "12 min", "3 hr", "2 days". Null when either time is missing.
 */
export function decidedIn(firstVoteAt: string | null, decidedAt: string | null) {
  if (!firstVoteAt || !decidedAt) return null;
  return formatDuration((Date.parse(decidedAt) - Date.parse(firstVoteAt)) / 1000);
}

/** A span of seconds, coarse: "42 sec", "12 min", "3 hr", "2 days". Never negative. */
export function formatDuration(totalSeconds: number) {
  const seconds = Math.max(0, Math.round(totalSeconds));
  if (seconds < 100) return `${seconds} sec`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 100) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} hr`;
  return `${Math.round(hours / 24)} days`;
}

/** "a.b.example.com" from "https://a.b.example.com/" — the receipt's "Start yours →" line. */
export const displayOrigin = (origin: string) =>
  origin.replace(/^https?:\/\//, '').replace(/\/$/, '');

/** "just now", "4 min ago", "3 h ago", "2 d ago": how long before `now` something happened. */
export function timeAgo(iso: string, now: Date) {
  const seconds = Math.max(0, Math.floor((now.getTime() - Date.parse(iso)) / 1000));
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.floor(hours / 24)} d ago`;
}

/** Time left until `iso`: "2d 03h", "1h 04m 12s", "4m 09s", "9s"; null once it has passed. */
export function countdown(iso: string, now: Date) {
  const total = Math.floor((Date.parse(iso) - now.getTime()) / 1000);
  if (total <= 0) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  const days = Math.floor(total / 86_400);
  const hours = Math.floor((total % 86_400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (days > 0) return `${days}d ${pad(hours)}h`;
  if (hours > 0) return `${hours}h ${pad(minutes)}m ${pad(seconds)}s`;
  if (minutes > 0) return `${minutes}m ${pad(seconds)}s`;
  return `${seconds}s`;
}
