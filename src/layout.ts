import { useEffect, useState } from 'preact/hooks';
import { useStore } from './store.ts';

/** width of the middle bar's column (side by side), and the width the five tabs need */
export const SIDE_BAR = 52;
/** width of the column of tabs on the right (without the safe area) */
export const SIDE_TABS = 52;

const subs = new Set<(w: number, h: number) => void>();
let size = { w: window.innerWidth, h: window.innerHeight };
/**
 * A phone held sideways reports the same safe area on both sides, but the notch is only on one. When the turn of the phone tells which side
 * that is, the other side gets no reserved room (`--notch-r` is 0 there; without the information the full safe area is kept).
 */
function notchSide(): void {
  const angle = screen.orientation?.angle ?? (typeof window.orientation === 'number' ? window.orientation : undefined);
  const root = document.documentElement.style;
  if (angle === 90) root.setProperty('--notch-r', '0px'); // turned to the left: the notch is on the left
  else root.removeProperty('--notch-r');
}
/** measures the window again; iPhones report the new size late (or the old one) in the first events after a turn, so it is measured again some time later */
function measure() {
  notchSide();
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (w === size.w && h === size.h) return;
  size = { w, h };
  subs.forEach((f) => f(w, h));
}
let settling: number[] = [];
function settle() {
  measure();
  settling.forEach(clearTimeout);
  // a turn can take a second or more: look again at these times after the last event
  settling = [40, 100, 200, 350, 600, 1000, 1500].map((ms) => window.setTimeout(measure, ms));
}
if (typeof window !== 'undefined') {
  window.addEventListener('resize', settle);
  window.addEventListener('orientationchange', settle);
  window.addEventListener('pageshow', settle);
  window.visualViewport?.addEventListener('resize', settle);
  screen.orientation?.addEventListener?.('change', settle);
  window.matchMedia('(orientation: landscape)').addEventListener?.('change', settle);
  // and a slow watchdog, in case no event comes at all
  window.setInterval(() => document.visibilityState === 'visible' && measure(), 250);
}

/** the window size, kept right after a turn of the phone */
export function useWindowSize(): { w: number; h: number } {
  const [s, setS] = useState(size);
  useEffect(() => {
    const f = (w: number, h: number) => setS({ w, h });
    subs.add(f);
    measure();
    return () => void subs.delete(f);
  }, []);
  return s;
}

/** true while the window is wider than it is tall (a phone held sideways, a computer) */
export function useWide(): boolean {
  const { w, h } = useWindowSize();
  return w > h;
}

/**
 * Preview and timeline side by side (the middle bar is a column between them) instead of one above the other.
 * Set in the Project tab: left-right, top-down, or (the default) by the shape of the window: wider than tall gets side by side.
 */
export function useSide(): boolean {
  const wide = useWide();
  const layout = useStore((s) => s.prefs.layout);
  return layout === 'columns' ? true : layout === 'rows' ? false : wide;
}
