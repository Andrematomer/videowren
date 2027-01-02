/**
 * The ring that fills while a finger is held still, like the press-and-hold ring of a pen in Windows: it shows that holding does something
 * (pick a strip up, fine control, box select) and how much longer it takes. It appears a moment after the touch (so quick taps and drags
 * never show it), sweeps once around, and pops when the hold takes effect. It goes away by itself when the finger lifts, moves off its
 * place or is joined by another finger, so the places that start a hold only say how long it takes: `ringStart(ms)`.
 */
import { isFirst } from './pointer.ts';
const SLOP = 12; // px: a finger that moves further than this is not holding
const OFFSET = 58; // px: the ring sits above the finger, where it can be seen (the capsule with the message rides there too)
const R = 17;
const C = 2 * Math.PI * R;

let root: HTMLDivElement | null = null;
let arc: SVGCircleElement | null = null;
let raf = 0;
let t0 = 0;
let dur = 0;
let delay = 0;
let ox = 0;
let oy = 0;
let live = false;

const fingers = new Map<number, { x: number; y: number }>();
/** where each finger was when the hold began: a finger that leaves its place ends the hold */
let origins = new Map<number, { x: number; y: number }>();
let last = { x: 0, y: 0 };

function ensure(): void {
  if (root) return;
  root = document.createElement('div');
  root.className = 'hold-ring';
  root.setAttribute('aria-hidden', 'true');
  root.innerHTML = `<svg viewBox="0 0 44 44"><circle class="trk" cx="22" cy="22" r="${R}"/><circle class="arc" cx="22" cy="22" r="${R}" stroke-dasharray="${C}" stroke-dashoffset="${C}" transform="rotate(-90 22 22)"/></svg>`;
  arc = root.querySelector('.arc');
  document.body.appendChild(root);
}

function hide(): void {
  if (root) root.style.opacity = '0';
  root?.classList.remove('pop');
}

function tick(now: number): void {
  if (!live || !root || !arc) return;
  const k = (now - t0) / dur;
  if (k >= 1) {
    live = false;
    arc.style.strokeDashoffset = '0';
    root.style.opacity = '';
    root.classList.add('pop');
    window.setTimeout(hide, 260);
    return;
  }
  const seen = Math.min(1, Math.max(0, (now - t0 - delay) / 140));
  root.style.opacity = String(seen);
  arc.style.strokeDashoffset = String(C * (1 - k));
  raf = requestAnimationFrame(tick);
}

/** a hold that takes `ms` has just begun at the finger (the last place a pointer touched down or moved to) */
export function ringStart(ms: number): void {
  // one finger, or two held still together (fine control of a picture in the preview)
  if (typeof document === 'undefined' || fingers.size > 2 || ms < 120) return;
  ensure();
  cancelAnimationFrame(raf);
  live = true;
  origins = new Map(fingers);
  if (fingers.size > 0) {
    ox = [...fingers.values()].reduce((n, f) => n + f.x, 0) / fingers.size;
    oy = [...fingers.values()].reduce((n, f) => n + f.y, 0) / fingers.size;
  } else {
    ox = last.x;
    oy = last.y;
  }
  dur = ms;
  delay = Math.min(180, ms * 0.35);
  t0 = performance.now();
  if (!root || !arc) return;
  root.classList.remove('pop');
  root.style.left = `${Math.min(window.innerWidth - 30, Math.max(30, ox))}px`;
  root.style.top = `${Math.max(34, oy - OFFSET)}px`;
  root.style.opacity = '0';
  arc.style.strokeDashoffset = String(C);
  raf = requestAnimationFrame(tick);
}

export function ringStop(): void {
  if (!live) return;
  live = false;
  cancelAnimationFrame(raf);
  hide();
}

if (typeof window !== 'undefined') {
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (isFirst(e)) fingers.clear(); // a new first finger: any finger whose lift was never reported is forgotten
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      last = { x: e.clientX, y: e.clientY };
      if (!isFirst(e)) ringStop();
    },
    true,
  );
  window.addEventListener(
    'pointermove',
    (e) => {
      if (!fingers.has(e.pointerId)) return;
      last = { x: e.clientX, y: e.clientY };
      const o = origins.get(e.pointerId) ?? { x: ox, y: oy };
      if (live && Math.hypot(e.clientX - o.x, e.clientY - o.y) > SLOP) ringStop();
    },
    true,
  );
  const up = (e: PointerEvent) => {
    fingers.delete(e.pointerId);
    ringStop();
  };
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', up, true);
}
