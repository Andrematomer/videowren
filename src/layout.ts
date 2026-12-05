import { useEffect, useState } from 'preact/hooks';

/** width of the middle bar's column (side by side), and the width the five tabs need */
export const SIDE_BAR = 52;
export const SIDE_TABS = 330;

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
 * Decided by the shape of the window only: wider than tall gets side by side, so it works the same on a computer.
 */
export function useSide(): boolean {
  return useWide();
}
