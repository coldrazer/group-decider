'use client';

import { useState, useSyncExternalStore } from 'react';

import { copyText, shareText } from '@/lib/api-client';

const noSubscription = () => () => {};
const readOrigin = () => window.location.origin;
const noOrigin = () => '';
const canShareNatively = () => typeof navigator.share === 'function';
const cannotShare = () => false;

/** The invite: the link, the message to send with it, Copy link and (on phones) Share. */
export function SharePanel({ slug, title }: { slug: string; title: string }) {
  const origin = useSyncExternalStore(noSubscription, readOrigin, noOrigin);
  const nativeShare = useSyncExternalStore(noSubscription, canShareNatively, cannotShare);
  const [copied, setCopied] = useState(false);

  const link = origin ? `${origin}/d/${slug}` : '';
  const message = shareText(title, link || `/d/${slug}`);

  async function copy() {
    if (!(await copyText(link))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <section aria-labelledby="share" className="card overflow-hidden">
      <div className="bg-accent-soft px-5 pt-5 pb-4 sm:px-6">
        <h2 id="share" className="font-display text-xl font-bold">
          <span aria-hidden="true">📣 </span>Share the link
        </h2>
        <p className="mt-1 text-sm text-ink">Drop it in the group chat. Voters only need a name.</p>
      </div>
      <div className="space-y-4 p-5 sm:p-6">
        <input
          readOnly
          value={link || `/d/${slug}`}
          aria-label="Decision link"
          onFocus={(event) => event.target.select()}
          className="field bg-surface-sunken font-mono text-sm"
        />
        <p className="text-sm text-muted">{message}</p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={copy}
            disabled={!link}
            className="btn btn-ink min-h-12 flex-1 sm:flex-none"
          >
            {copied ? 'Copied ✓' : 'Copy link'}
          </button>
          {nativeShare && (
            <button
              type="button"
              onClick={() => navigator.share({ title, text: message, url: link }).catch(() => {})}
              className="btn btn-secondary min-h-12 flex-1 sm:flex-none"
            >
              Share…
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
