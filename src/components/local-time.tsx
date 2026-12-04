'use client';

import { useSyncExternalStore } from 'react';

import { formatDay, formatWhen } from '@/lib/format';

const noSubscription = () => () => {};
const viewerZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const serverZone = () => 'UTC';

/**
 * A date in the viewer's own time zone. The server doesn't know it, so the HTML says
 * "… UTC" and hydration keeps that; the browser then switches to its zone, without a
 * hydration mismatch (DEBUG_LOG.md, BUG-6).
 */
export function LocalTime({ iso, show = 'when' }: { iso: string; show?: 'when' | 'day' }) {
  const timeZone = useSyncExternalStore(noSubscription, viewerZone, serverZone);
  return (
    <time dateTime={iso}>
      {show === 'day' ? formatDay(iso, timeZone) : formatWhen(iso, timeZone)}
    </time>
  );
}
