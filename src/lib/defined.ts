/**
 * The value, or an error naming what was missing. For the few places where absence can
 * only mean a bug (a test fixture, a regex group that always matches), instead of a
 * non-null assertion, which would hide the bug as a later `undefined`.
 */
export function defined<T>(value: T | null | undefined, what = 'value'): T {
  if (value === null || value === undefined) throw new Error(`Expected ${what}, got ${value}`);
  return value;
}
