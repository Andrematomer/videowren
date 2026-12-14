import { useEffect, useState } from 'preact/hooks';
import { useStore } from './store.ts';

/** width of the middle bar's column (side by side), and the width the five tabs need */
export const SIDE_BAR = 52;
/** width of the column of tabs on the right (without the safe area) */
export const SIDE_TABS = 64;

/** true while the window is wider than it is tall (a phone held sideways, a computer) */
export function useWide(): boolean {
  const [wide, setWide] = useState(() => window.innerWidth > window.innerHeight);
  useEffect(() => {
    const f = () => setWide(window.innerWidth > window.innerHeight);
    window.addEventListener('resize', f);
    return () => window.removeEventListener('resize', f);
  }, []);
  return wide;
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
