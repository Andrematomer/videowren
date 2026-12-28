/** "Reduce UI motion" (Settings): every slide, fade and glide of the interface jumps straight to where it ends up */
export function applyReduceMotion(on: boolean): void {
  if (typeof document !== 'undefined') document.documentElement.classList.toggle('reduce-motion', on);
}

/** true while the setting is on (for the animations that are drawn by code and not by CSS) */
export function reducedMotion(): boolean {
  return typeof document !== 'undefined' && document.documentElement.classList.contains('reduce-motion');
}

/** a time for an animation made by code: 1 ms when motion is reduced, so it ends on its next frame */
export function motionMs(ms: number): number {
  return reducedMotion() ? 1 : ms;
}
