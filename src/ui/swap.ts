import { useEffect, useRef, useState } from 'preact/hooks';
import { reducedMotion } from '../motion.ts';

/**
 * When `key` changes between two real values, the old content slides down and fades (swap-out) FIRST,
 * and only then the new content takes its place and slides back up (swap-in). Going from or to
 * "nothing" (key '') changes at once: that is an opening or closing, which has its own animation.
 */
export function useSwap<T>(value: T, key: string, ms0 = 120, instant = false): { shown: T; cls: string } {
  const ms = reducedMotion() ? 0 : ms0;
  const [st, setSt] = useState<{ key: string; phase: '' | 'in' }>({ key, phase: '' });
  const last = useRef(value);
  const latest = useRef(value);
  latest.current = value;
  const pending = st.key !== key;
  const direct = pending && (st.key === '' || key === '');
  useEffect(() => {
    if (st.key === key) return;
    if (direct) return setSt({ key, phase: '' });
    if (instant) return setSt({ key, phase: 'in' }); // no waiting for the old content to leave: the new one is there at once, with a short slide
    // old content has been sliding down since this very render; swap it when it is gone
    const a = window.setTimeout(() => setSt({ key, phase: 'in' }), ms);
    return () => clearTimeout(a);
  }, [key, st.key]);
  useEffect(() => {
    if (st.phase !== 'in') return;
    const b = window.setTimeout(() => setSt((s) => ({ ...s, phase: '' })), ms + 30);
    return () => clearTimeout(b);
  }, [st.phase, st.key]);
  if (pending && !direct && instant) {
    last.current = value;
    return { shown: value, cls: 'swap-in' };
  }
  if (pending && !direct) return { shown: last.current, cls: 'swap-out' };
  last.current = value;
  return { shown: value, cls: st.phase === 'in' ? 'swap-in' : '' };
}
