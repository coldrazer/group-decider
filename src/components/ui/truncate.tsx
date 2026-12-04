'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * One line of text with an ellipsis when it doesn't fit. Only when it really is cut
 * off does it become a button: a tap (or Enter) shows the whole name, another tap folds
 * it again. Screen readers always get the full text.
 */
export function Truncate({ text, className = '' }: { text: string; className?: string }) {
  const ref = useRef<HTMLElement | null>(null);
  const [cut, setCut] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element || expanded) return;
    const measure = () => setCut(element.scrollWidth > element.clientWidth + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [text, expanded, cut]);

  if (!cut && !expanded) {
    return (
      <span ref={ref} className={`clamp-1 ${className}`}>
        {text}
      </span>
    );
  }
  return (
    <button
      ref={(element) => {
        ref.current = element;
      }}
      type="button"
      aria-expanded={expanded}
      title={expanded ? undefined : text}
      onClick={() => setExpanded((open) => !open)}
      data-truncated={expanded ? undefined : 'true'}
      className={`clamp-1 -my-3 max-w-full cursor-pointer rounded-sm py-3 ${className}`}
    >
      {text}
    </button>
  );
}
