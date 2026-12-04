'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { copyText, trackEvent } from '@/lib/api-client';
import { shareSummary, shareTitle, type ReceiptData } from '@/lib/receipt';
import { useActionLock } from '@/lib/use-action-lock';

import { ReceiptCard } from './receipt-card';
import { Button } from './ui/button';
import { useToast } from './ui/toast';

export const RECEIPT_SIZE = { width: 1080, height: 1350 } as const;

const noSubscription = () => () => {};
const canShareNatively = () => typeof navigator.share === 'function';
const cannotShare = () => false;

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(null)));

/**
 * The receipt card with its two actions. Download PNG renders a second copy of the card
 * off-screen at the real 1080×1350 and turns it into a PNG with html-to-image (loaded only
 * when someone taps it). Share uses the phone's share sheet, or copies the link where
 * there isn't one. Views, downloads and shares are logged for the host's dashboard; the
 * view once per page, when the card actually scrolls into sight.
 */
export function ReceiptPanel({ receipt }: { receipt: ReceiptData }) {
  const toast = useToast();
  const frame = useRef<HTMLDivElement>(null);
  const exportFrame = useRef<HTMLDivElement>(null);
  const nativeShare = useSyncExternalStore(noSubscription, canShareNatively, cannotShare);
  const [exporting, setExporting] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [copied, setCopied] = useState(false);
  const lock = useActionLock();
  const { slug } = receipt;

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        trackEvent(slug, { kind: 'receipt_viewed' });
        observer.disconnect();
      },
      { threshold: 0.4 },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [slug]);

  async function download() {
    if (!lock.acquire()) return;
    setExporting(true);
    try {
      await nextFrame(); // let React mount the full-size copy
      await document.fonts.ready;
      const node = exportFrame.current;
      if (!node) throw new Error('The receipt is not on the page');
      const { toPng } = await import('html-to-image');
      const options = { ...RECEIPT_SIZE, pixelRatio: 1, cacheBust: true };
      // Safari often leaves fonts and emoji out of the first render; the second is right.
      if (/^((?!chrome|android).)*safari/i.test(navigator.userAgent)) await toPng(node, options);
      const url = await toPng(node, options);
      const link = document.createElement('a');
      link.href = url;
      link.download = `fairness-receipt-${slug}.png`;
      link.click();
      trackEvent(slug, { kind: 'receipt_downloaded' });
      toast.show({ message: 'Receipt saved as a PNG ✓' });
    } catch {
      toast.show({
        tone: 'error',
        message: 'Couldn’t make the image on this device. A screenshot of the card works too.',
      });
    } finally {
      setExporting(false);
      lock.release();
    }
  }

  async function share() {
    const title = shareTitle(receipt);
    if (!lock.acquire()) return;
    if (nativeShare) {
      setSharing(true);
      try {
        await navigator.share({
          title,
          text: `${title}. ${shareSummary(receipt)}.`,
          url: receipt.link,
        });
        trackEvent(slug, { kind: 'receipt_shared', channel: 'native_share' });
      } catch {
        // Closed the share sheet: nothing to do.
      } finally {
        setSharing(false);
        lock.release();
      }
      return;
    }
    if (await copyText(receipt.link)) {
      trackEvent(slug, { kind: 'receipt_shared', channel: 'copy' });
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      toast.show({ message: 'Link copied. Paste it in the group chat.' });
    } else {
      toast.show({
        tone: 'error',
        message: 'Couldn’t copy the link. Copy it from the address bar.',
      });
    }
    lock.release();
  }

  return (
    <section aria-label="Fairness Receipt" className="space-y-4">
      <div
        ref={frame}
        className="receipt-frame overflow-hidden rounded-card shadow-receipt"
        data-receipt-frame
      >
        <ReceiptCard receipt={receipt} headingId="receipt-title" />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button
          variant="ink"
          onClick={download}
          busy={exporting}
          busyLabel="Saving…"
          className="min-h-13 px-3 text-base"
        >
          Download PNG
        </Button>
        <Button
          variant="secondary"
          onClick={share}
          busy={sharing}
          className="min-h-13 px-3 text-base"
        >
          {copied ? 'Copied ✓' : nativeShare ? 'Share' : 'Copy link'}
        </Button>
      </div>

      {exporting && (
        // The full-size copy html-to-image draws. Off-screen, and hidden from assistive tech.
        <div aria-hidden="true" className="pointer-events-none fixed top-0 -left-[12000px]">
          <div ref={exportFrame} className="receipt-frame" style={{ width: RECEIPT_SIZE.width }}>
            <ReceiptCard receipt={receipt} />
          </div>
        </div>
      )}
    </section>
  );
}
