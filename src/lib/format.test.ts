import { describe, expect, it } from 'vitest';

import { countdown, decidedIn, displayOrigin, formatDuration, initials, timeAgo } from './format';

describe('format', () => {
  it('initials', () => {
    expect(initials('Alex Kim')).toBe('AK');
    expect(initials('maya')).toBe('M');
    expect(initials('  jo   de  la cruz ')).toBe('JD');
    expect(initials('   ')).toBe('?');
    expect(initials('Émile')).toBe('É');
  });

  it('decidedIn counts from the first ballot to Decide', () => {
    const at = (seconds: number) => new Date(Date.UTC(2026, 11, 2, 19, 0, seconds)).toISOString();
    expect(decidedIn(at(0), at(42))).toBe('42 sec');
    expect(decidedIn(at(0), at(99))).toBe('99 sec');
    expect(decidedIn(at(0), at(100))).toBe('2 min');
    expect(decidedIn(at(0), at(60 * 99))).toBe('99 min');
    expect(decidedIn(at(0), at(60 * 60 * 5))).toBe('5 hr');
    expect(decidedIn(at(0), at(60 * 60 * 24 * 3))).toBe('3 days');
    expect(decidedIn(null, at(5))).toBeNull();
    expect(decidedIn(at(10), at(0))).toBe('0 sec'); // clock skew never goes negative
  });

  it('displayOrigin drops the scheme', () => {
    expect(displayOrigin('https://decide.example.com')).toBe('decide.example.com');
    expect(displayOrigin('http://localhost:3000/')).toBe('localhost:3000');
  });

  it('formatDuration', () => {
    expect(formatDuration(41.6)).toBe('42 sec');
    expect(formatDuration(-3)).toBe('0 sec');
    expect(formatDuration(150)).toBe('3 min');
  });

  it('timeAgo', () => {
    const now = new Date('2026-12-02T18:00:00.000Z');
    const before = (seconds: number) => new Date(now.getTime() - seconds * 1000).toISOString();
    expect(timeAgo(before(10), now)).toBe('just now');
    expect(timeAgo(before(-30), now)).toBe('just now'); // a clock a little ahead
    expect(timeAgo(before(60 * 4), now)).toBe('4 min ago');
    expect(timeAgo(before(60 * 60 * 3 + 5), now)).toBe('3 h ago');
    expect(timeAgo(before(60 * 60 * 50), now)).toBe('2 d ago');
  });

  it('countdown', () => {
    const now = new Date('2026-12-02T18:00:00.000Z');
    const after = (seconds: number) => new Date(now.getTime() + seconds * 1000).toISOString();
    expect(countdown(after(9), now)).toBe('9s');
    expect(countdown(after(4 * 60 + 9), now)).toBe('4m 09s');
    expect(countdown(after(3600 + 4 * 60 + 12), now)).toBe('1h 04m 12s');
    expect(countdown(after(2 * 86_400 + 3 * 3600), now)).toBe('2d 03h');
    expect(countdown(after(0), now)).toBeNull();
    expect(countdown(after(-60), now)).toBeNull();
  });
});
