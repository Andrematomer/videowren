import type { ComponentChildren } from 'preact';
import { createPortal } from 'preact/compat';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Info } from './icons.tsx';

/**
 * A small ⓘ next to a title. Tapping it opens a bubble with the explanation (tap again, tap anywhere else, scroll or Escape closes it), so the
 * tabs show their controls and not paragraphs of text.
 */
export function InfoTip({ label, children }: { label: string; children: ComponentChildren }) {
  const [at, setAt] = useState<{ left: number; top?: number; bottom?: number; arrow: number; w: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const bubble = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!at) return;
    const close = () => setAt(null);
    const down = (e: Event) => {
      const t = e.target as Node;
      if (btn.current?.contains(t) || bubble.current?.contains(t)) return;
      close();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close();
    };
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('keydown', key, true);
    document.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('keydown', key, true);
      document.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [at]);

  const toggle = () => {
    if (at) return setAt(null);
    const b = btn.current;
    if (!b) return;
    const r = b.getBoundingClientRect();
    const w = Math.min(300, window.innerWidth - 24);
    const cx = r.left + r.width / 2;
    const left = Math.max(12, Math.min(cx - w / 2, window.innerWidth - w - 12));
    // below the ⓘ, unless it is in the lower part of the screen
    const up = r.bottom > window.innerHeight * 0.6;
    setAt(up ? { left, bottom: window.innerHeight - r.top + 8, arrow: cx - left, w } : { left, top: r.bottom + 8, arrow: cx - left, w });
  };

  return (
    <>
      <button ref={btn} type="button" class="info-btn" aria-label={`About ${label}`} aria-expanded={!!at} onClick={toggle}>
        <Info />
      </button>
      {at &&
        createPortal(
          <div ref={bubble} class={`info-bubble ${at.bottom !== undefined ? 'up' : ''}`} role="note" style={{ left: `${at.left}px`, width: `${at.w}px`, top: at.top !== undefined ? `${at.top}px` : undefined, bottom: at.bottom !== undefined ? `${at.bottom}px` : undefined, '--arrow': `${at.arrow}px` }}>
            {children}
          </div>,
          document.body,
        )}
    </>
  );
}
