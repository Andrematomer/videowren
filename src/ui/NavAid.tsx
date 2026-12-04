import { useEffect, useRef } from 'preact/hooks';

/**
 * An experimental aid for finding your way on the timeline: while the view is being scrolled or zoomed (and only then) a faint texture lies over it
 * that moves with the content, so that it is easy to see how far and which way things went.
 *  - voronoi: irregular cells. Their size is fixed when a touch begins and then follows the zoom, so zooming out makes them dense; a new touch
 *    starts them over (new cell pattern, normal size).
 *  - grid: vertical lines at round times; the fine ones fade out while the coarser ones fade in, like the grid of a 3D view.
 * Both are drawn small and scaled up (they are soft by nature), and fade away on release.
 */
export type NavAidMode = 'none' | 'voronoi' | 'grid';

const CELL = 84; // size of a voronoi cell in screen pixels when a touch begins
const STEPS = [0.01, 0.05, 0.1, 0.5, 1, 5, 10, 30, 60, 300, 600, 1800, 3600];

function hash(x: number, y: number, seed: number): [number, number] {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  const a = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  const b = ((h ^ (h >>> 13)) >>> 0) / 4294967296;
  return [a, b];
}

export function NavAid({ mode, scroller, getPps, touching, lastInput }: { mode: NavAidMode; scroller: { current: HTMLElement | null }; getPps: () => number; touching: { current: boolean }; lastInput: { current: number } }) {
  const cv = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (mode === 'none') return;
    const canvas = cv.current;
    const el = scroller.current;
    if (!canvas || !el) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    let raf = 0;
    let wasTouching = false;
    let pps0 = getPps();
    let seed = 1;
    let last = { x: el.scrollLeft, y: el.scrollTop, p: pps0 };
    let moved = false;
    let on = false;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const x = el.scrollLeft;
      const y = el.scrollTop;
      const p = getPps();
      const t = touching.current;
      if (t && !wasTouching) {
        // a new touch: the pattern starts over at its normal size
        pps0 = p;
        seed = (Math.random() * 1e6) | 0;
        moved = false;
      }
      wasTouching = t;
      if (x !== last.x || y !== last.y || p !== last.p) moved = true;
      last = { x, y, p };
      const wheel = performance.now() - lastInput.current < 320;
      const want = (t && moved) || wheel;
      if (want !== on) {
        on = want;
        canvas.classList.toggle('on', on);
      }
      if (!on) return;
      const q = mode === 'grid' ? 1 : 3; // the cells are soft anyway and cost per pixel; the lines are drawn sharp
      const W = Math.max(8, Math.round(el.clientWidth / q));
      const H = Math.max(8, Math.round(el.clientHeight / q));
      if (canvas.width !== W || canvas.height !== H) {
        canvas.width = W;
        canvas.height = H;
      }
      const sx = W / el.clientWidth;
      const sy = H / el.clientHeight;
      ctx.clearRect(0, 0, W, H);
      if (mode === 'grid') {
        // lines at multiples of a step; a step whose lines are closer than ~10 px is invisible, one wider than ~60 px is full strength
        for (const step of STEPS) {
          const gap = step * p;
          const a = Math.min(1, Math.max(0, (gap - 9) / 50)) * 0.34;
          if (a <= 0.01 || gap > 4000) continue;
          ctx.fillStyle = `rgba(255,255,255,${a.toFixed(3)})`;
          const t0 = x / p;
          const n0 = Math.ceil(t0 / step);
          for (let n = n0; ; n++) {
            const px = (n * step * p - x) * sx;
            if (px > W) break;
            ctx.fillRect(Math.round(px), 0, 1, H);
          }
        }
        return;
      }
      // voronoi: the cells live in (seconds, pixels) so they move with the content and widen with the zoom
      const cw = (CELL * 1) / pps0; // seconds per cell
      const ch = CELL; // pixels per cell
      const img = ctx.createImageData(W, H);
      const d = img.data;
      for (let j = 0; j < H; j++) {
        const wy = (y + j / sy) / ch;
        const cy = Math.floor(wy);
        for (let i = 0; i < W; i++) {
          const wx = (x + i / sx) / p / cw;
          const cx = Math.floor(wx);
          let d1 = 1e9;
          let d2 = 1e9;
          for (let oy = -1; oy <= 1; oy++)
            for (let ox = -1; ox <= 1; ox++) {
              const [a, b] = hash(cx + ox, cy + oy, seed);
              // distance in screen pixels (the cell is wider or narrower on screen as the zoom changes)
              const dx = (cx + ox + a - wx) * cw * p;
              const dy = (cy + oy + b - wy) * ch;
              const dd = Math.hypot(dx, dy);
              if (dd < d1) (d2 = d1), (d1 = dd);
              else if (dd < d2) d2 = dd;
            }
          const edge = d2 - d1; // 0 on the border between two cells
          const k = edge < 3 ? 1 - edge / 3 : 0;
          const o = (j * W + i) * 4;
          d[o] = d[o + 1] = d[o + 2] = 255;
          d[o + 3] = Math.round(k * 0.3 * 255 + (d1 < 1.6 ? 60 : 0));
        }
      }
      ctx.putImageData(img, 0, 0);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      canvas.classList.remove('on');
    };
  }, [mode]);
  if (mode === 'none') return null;
  return <canvas ref={cv} class="nav-aid" aria-hidden="true" />;
}
