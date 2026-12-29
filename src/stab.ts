import type { Clip, Crop, StabPose, Stabilizer } from './types.ts';

/**
 * Video stabilizer, the maths. Nothing here touches the screen or the file.
 *
 * 1. Tracking: two small grey pictures (about 320 px) are compared block by block (a coarse-to-fine search in three
 *    sizes, then a sub-pixel step). The block movements are fitted by one move + turn + zoom of the whole picture; blocks
 *    that disagree (a walking person, a bird) are dropped, so the background decides.
 * 2. The moves of all frames are added up into the camera path of the shot.
 * 3. A smoothed copy of that path is what the camera "should" have done (strength 1: never move). The difference of the
 *    two, frame by frame, is the correction that is drawn into the picture (see geometry.ts drawFrame).
 * 4. Auto crop finds the biggest crop that never shows the empty edges of the moved picture.
 */

// ---------- tracking ----------

export interface Luma {
  w: number;
  h: number;
  d: Uint8Array;
}
/** the grey picture at full, half and quarter size */
export type Pyr = [Luma, Luma, Luma];

/** the long side (pixels) of the pictures that are compared */
export const ANALYSIS_LONG = 320;

export function halve(a: Luma): Luma {
  const w = a.w >> 1;
  const h = a.h >> 1;
  const d = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = 2 * y * a.w + 2 * x;
      d[y * w + x] = (a.d[i]! + a.d[i + 1]! + a.d[i + a.w]! + a.d[i + a.w + 1]! + 2) >> 2;
    }
  }
  return { w, h, d };
}

export function pyramid(l: Luma): Pyr {
  const l1 = halve(l);
  return [l, l1, halve(l1)];
}

/** grey values (BT.601) from RGBA pixels */
export function lumaOf(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): Luma {
  const d = new Uint8Array(w * h);
  for (let i = 0, j = 0; j < d.length; i += 4, j++) d[j] = (77 * rgba[i]! + 150 * rgba[i + 1]! + 29 * rgba[i + 2]!) >> 8;
  return { w, h, d };
}

const S = 32; // block size at full size
const R2 = 5; // search radius at quarter size (= 20 px at full size, the finer steps add 3 more)
const TEXTURE = 3; // blocks flatter than this (mean distance from their own mean, in grey steps) say nothing: sky, walls
const SURE = 0.7; // the best match must cost less than this share of the average match, or the block is ambiguous

function sad(p: Luma, px: number, py: number, c: Luma, cx: number, cy: number, bs: number): number {
  let s = 0;
  for (let y = 0; y < bs; y++) {
    let i = (py + y) * p.w + px;
    let j = (cy + y) * c.w + cx;
    for (let x = 0; x < bs; x++, i++, j++) {
      const d = p.d[i]! - c.d[j]!;
      s += d < 0 ? -d : d;
    }
  }
  return s;
}

/** where the block of `pp` at (X, Y) went in `cc`, in full-size pixels (with a fraction), or null when the block can not be trusted */
function matchBlock(pp: Pyr, cc: Pyr, X: number, Y: number): [number, number] | null {
  const p1 = pp[1];
  const b1 = S / 2;
  let sum = 0;
  for (let y = 0; y < b1; y++) for (let x = 0; x < b1; x++) sum += p1.d[(Y / 2 + y) * p1.w + X / 2 + x]!;
  const mean = sum / (b1 * b1);
  let dev = 0;
  for (let y = 0; y < b1; y++) for (let x = 0; x < b1; x++) dev += Math.abs(p1.d[(Y / 2 + y) * p1.w + X / 2 + x]! - mean);
  if (dev / (b1 * b1) < TEXTURE) return null;

  // quarter size: everything within +-R2
  const p2 = pp[2];
  const c2 = cc[2];
  const b2 = S / 4;
  const x2 = X / 4;
  const y2 = Y / 4;
  let best = Infinity;
  let bx = 0;
  let by = 0;
  let total = 0;
  let count = 0;
  for (let dy = -R2; dy <= R2; dy++) {
    const yy = y2 + dy;
    if (yy < 0 || yy + b2 > c2.h) continue;
    for (let dx = -R2; dx <= R2; dx++) {
      const xx = x2 + dx;
      if (xx < 0 || xx + b2 > c2.w) continue;
      const cost = sad(p2, x2, y2, c2, xx, yy, b2);
      total += cost;
      count++;
      if (cost < best) (best = cost), (bx = dx), (by = dy);
    }
  }
  if (count < 9 || best > SURE * (total / count)) return null;

  // half size and full size: a step of one around the guess
  const refine = (p: Luma, c: Luma, bs: number, x0: number, y0: number, gx: number, gy: number): [number, number, number] => {
    let b = Infinity;
    let rx = gx;
    let ry = gy;
    for (let dy = -1; dy <= 1; dy++) {
      const yy = y0 + gy + dy;
      if (yy < 0 || yy + bs > c.h) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x0 + gx + dx;
        if (xx < 0 || xx + bs > c.w) continue;
        const cost = sad(p, x0, y0, c, xx, yy, bs);
        if (cost < b) (b = cost), (rx = gx + dx), (ry = gy + dy);
      }
    }
    return [rx, ry, b];
  };
  const [d1x, d1y] = refine(pp[1], cc[1], b1, X / 2, Y / 2, 2 * bx, 2 * by);
  const [d0x, d0y, c0] = refine(pp[0], cc[0], S, X, Y, 2 * d1x, 2 * d1y);

  // a fraction of a pixel: the lowest point of a parabola through the cost at the best place and its two neighbours
  const l0 = pp[0];
  const m0 = cc[0];
  const cost = (dx: number, dy: number): number => {
    const xx = X + dx;
    const yy = Y + dy;
    return xx < 0 || yy < 0 || xx + S > m0.w || yy + S > m0.h ? NaN : sad(l0, X, Y, m0, xx, yy, S);
  };
  const frac = (a: number, b: number): number => {
    if (Number.isNaN(a) || Number.isNaN(b)) return 0;
    const den = a - 2 * c0 + b;
    return den > 1e-9 ? Math.max(-0.5, Math.min(0.5, (a - b) / (2 * den))) : 0;
  };
  return [d0x + frac(cost(d0x - 1, d0y), cost(d0x + 1, d0y)), d0y + frac(cost(d0x, d0y - 1), cost(d0x, d0y + 1))];
}

/** how a picture moved between two frames: a point p (pixels from the middle) went to [[a, -b], [b, a]] p + t */
export interface Motion {
  a: number;
  b: number;
  tx: number;
  ty: number;
  /** blocks that agreed */
  n: number;
}

interface Pt {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

const median = (v: number[]): number => {
  if (v.length === 0) return 0;
  const s = [...v].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

function lsq(pts: Pt[], keep: boolean[]): Motion | null {
  let n = 0;
  let mx = 0;
  let my = 0;
  let nx = 0;
  let ny = 0;
  pts.forEach((p, i) => {
    if (!keep[i]) return;
    n++;
    mx += p.x;
    my += p.y;
    nx += p.x + p.vx;
    ny += p.y + p.vy;
  });
  if (n < 3) return null;
  mx /= n;
  my /= n;
  nx /= n;
  ny /= n;
  let num1 = 0;
  let num2 = 0;
  let den = 0;
  pts.forEach((p, i) => {
    if (!keep[i]) return;
    const x = p.x - mx;
    const y = p.y - my;
    const u = p.x + p.vx - nx;
    const v = p.y + p.vy - ny;
    num1 += x * u + y * v;
    num2 += x * v - y * u;
    den += x * x + y * y;
  });
  if (den < 1e-6) return null;
  const a = num1 / den;
  const b = num2 / den;
  return { a, b, tx: nx - (a * mx - b * my), ty: ny - (b * mx + a * my), n };
}

/** the one move + turn + zoom that fits the block movements best, ignoring blocks that disagree with the rest */
export function fitMotion(pts: Pt[]): Motion | null {
  if (pts.length < 6) return null;
  const mvx = median(pts.map((p) => p.vx));
  const mvy = median(pts.map((p) => p.vy));
  const off = pts.map((p) => Math.hypot(p.vx - mvx, p.vy - mvy));
  const tol = Math.max(1.5, 3 * median(off));
  let keep = off.map((d) => d <= tol);
  let m = lsq(pts, keep);
  if (!m) return null;
  for (let round = 0; round < 2; round++) {
    const res = pts.map((p) => Math.hypot(m!.a * p.x - m!.b * p.y + m!.tx - (p.x + p.vx), m!.b * p.x + m!.a * p.y + m!.ty - (p.y + p.vy)));
    const t = Math.max(0.5, 2.5 * median(res.filter((_, i) => keep[i])));
    const next = res.map((r) => r <= t);
    if (next.filter(Boolean).length < 5) break;
    keep = next;
    const f = lsq(pts, keep);
    if (!f) break;
    m = f;
  }
  return m.n >= Math.max(5, pts.length * 0.3) ? m : null;
}

/** where the blocks are looked at: an even grid with a margin, on multiples of 4 so every size of the pyramid lines up */
function gridOf(w: number, h: number): [number, number][] {
  const margin = 12;
  const fit = (len: number): number[] => {
    const room = len - 2 * margin - S;
    if (room < 0) return [];
    const n = Math.floor(room / 36) + 1;
    return Array.from({ length: n }, (_, i) => margin + Math.round(((n === 1 ? room / 2 : (room * i) / (n - 1)) as number) / 4) * 4);
  };
  const xs = fit(w);
  const ys = fit(h);
  return ys.flatMap((y) => xs.map((x) => [x, y] as [number, number]));
}

/** how the picture moved from `prev` to `cur`, or null when nothing reliable could be told (blur, a cut, a flat wall) */
export function trackPair(prev: Pyr, cur: Pyr): Motion | null {
  const w = prev[0].w;
  const h = prev[0].h;
  const pts: Pt[] = [];
  for (const [X, Y] of gridOf(w, h)) {
    const v = matchBlock(prev, cur, X, Y);
    if (v) pts.push({ x: X + S / 2 - w / 2, y: Y + S / 2 - h / 2, vx: v[0], vy: v[1] });
  }
  return fitMotion(pts);
}

// ---------- the camera path ----------

/** the camera path so far: 4 numbers per sample, as in `Stabilizer.p` */
export class PathBuilder {
  t: number[] = [];
  p: number[] = [];
  private x = 0;
  private y = 0;
  private r = 0;
  private z = 0;
  lost = 0;
  /** `m` is how the picture moved since the sample before (null: unknown, taken as no move); `w` is the width of the compared pictures */
  add(time: number, m: Motion | null, w: number): void {
    if (this.t.length > 0) {
      if (!m) this.lost++;
      const mm = m ?? { a: 1, b: 0, tx: 0, ty: 0, n: 0 };
      const s = Math.hypot(mm.a, mm.b);
      const th = Math.atan2(mm.b, mm.a);
      // total = this move after the total so far
      const c = Math.cos(th) * s;
      const sn = Math.sin(th) * s;
      const nx = c * this.x - sn * this.y + mm.tx / w;
      const ny = sn * this.x + c * this.y + mm.ty / w;
      this.x = nx;
      this.y = ny;
      this.r += th;
      this.z += Math.log(s);
    }
    this.t.push(Math.round(time * 1000) / 1000);
    const q = (v: number) => Math.round(v * 1e5) / 1e5;
    this.p.push(q(this.x), q(this.y), q(this.r), q(this.z));
  }
}

// ---------- smoothing ----------

/** how far each value is carried by `i` steps outside 0..n-1, bounced back at the ends */
const bounce = (i: number, n: number): number => {
  const m = ((i % (2 * n)) + 2 * n) % (2 * n);
  return m < n ? m : 2 * n - 1 - m;
};

function boxPass(src: Float64Array, w: number): Float64Array {
  const n = src.length;
  const r = (w - 1) >> 1;
  const pre = new Float64Array(n + 2 * r + 1);
  for (let i = 0; i < n + 2 * r; i++) pre[i + 1] = pre[i]! + src[bounce(i - r, n)]!;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = (pre[i + w]! - pre[i]!) / w;
  return out;
}

/** three box blurs make a bell curve: a gaussian blur of the series, sigma in samples, in time proportional to the length only */
export function gaussSmooth(src: ArrayLike<number>, sigma: number): Float64Array {
  let cur: Float64Array = Float64Array.from(src);
  if (sigma < 0.3 || cur.length < 2) return cur;
  const n = 3;
  const ideal = Math.sqrt((12 * sigma * sigma) / n + 1);
  let wl = Math.floor(ideal);
  if (wl % 2 === 0) wl--;
  wl = Math.max(1, wl);
  const wu = wl + 2;
  const m = Math.round((12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4));
  for (let i = 0; i < n; i++) {
    const w = i < m ? wl : wu;
    if (w > 1) cur = boxPass(cur, w);
  }
  return cur;
}

/** the time scale of the smoothing for a strength: from a twentieth of a second to a quarter of a minute (the top of the scale never moves at all) */
export const sigmaSeconds = (strength: number): number => 0.05 * Math.pow(300, Math.max(0, Math.min(1, strength)));
export const LOCKED = 0.995;

const MAX_MOVE = 0.25; // picture widths
const MAX_TURN = 0.35; // radians, 20 degrees
const MAX_ZOOM_LN = 0.35;

const cache = new WeakMap<Stabilizer, { strength: number; k: Float32Array }>();

/** the correction at every sample: 4 numbers each (x, y, turn, ln zoom) */
export function corrections(st: Stabilizer): Float32Array {
  const hit = cache.get(st);
  if (hit && hit.strength === st.strength) return hit.k;
  const n = st.t.length;
  const k = new Float32Array(n * 4);
  if (n >= 2 && st.strength > 0) {
    const span = st.t[n - 1]! - st.t[0]!;
    const rate = span > 0 ? (n - 1) / span : 30;
    const sig = sigmaSeconds(st.strength) * rate;
    const chan = (c: number): Float64Array => Float64Array.from({ length: n }, (_, i) => st.p[i * 4 + c]!);
    const raw = [chan(0), chan(1), chan(2), chan(3)];
    const sm = raw.map((r) => {
      if (st.strength >= LOCKED) return new Float64Array(n).fill(r.reduce((a, b) => a + b, 0) / n);
      return gaussSmooth(r, sig);
    });
    for (let i = 0; i < n; i++) {
      // K = smoothed path after the inverse of the real path
      const dr = sm[2]![i]! - raw[2]![i]!;
      const dz = sm[3]![i]! - raw[3]![i]!;
      const s = Math.exp(dz);
      const c = Math.cos(dr) * s;
      const sn = Math.sin(dr) * s;
      const tx = sm[0]![i]! - (c * raw[0]![i]! - sn * raw[1]![i]!);
      const ty = sm[1]![i]! - (sn * raw[0]![i]! + c * raw[1]![i]!);
      const cl = (v: number, m: number) => Math.max(-m, Math.min(m, v));
      k[i * 4] = cl(tx, MAX_MOVE);
      k[i * 4 + 1] = cl(ty, MAX_MOVE);
      k[i * 4 + 2] = cl(dr, MAX_TURN);
      k[i * 4 + 3] = cl(dz, MAX_ZOOM_LN);
    }
  }
  cache.set(st, { strength: st.strength, k });
  return k;
}

/** the correction for the moment `t` (seconds in the source file), or undefined when there is nothing to correct */
export function stabAt(clip: Pick<Clip, 'stab'>, t: number): StabPose | undefined {
  const st = clip.stab;
  if (!st || st.strength <= 0 || st.t.length < 2) return undefined;
  const k = corrections(st);
  const ts = st.t;
  const n = ts.length;
  const tt = Math.max(ts[0]!, Math.min(ts[n - 1]!, t)); // outside what was analysed the picture is held as it is at the nearest end
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (ts[mid]! <= tt) lo = mid;
    else hi = mid;
  }
  const span = ts[hi]! - ts[lo]!;
  const f = span > 1e-9 ? (tt - ts[lo]!) / span : 0;
  const g = (c: number) => k[lo * 4 + c]! + (k[hi * 4 + c]! - k[lo * 4 + c]!) * f;
  return { x: g(0), y: g(1), rot: g(2), s: Math.exp(g(3)) };
}

// ---------- auto crop ----------

type V = [number, number];

const area = (poly: V[]): number => {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
};

/** the part of the convex polygon `subject` that lies inside the convex polygon `clipper` */
export function clipConvex(subject: V[], clipper: V[]): V[] {
  if (subject.length === 0 || clipper.length < 3) return [];
  const sign = area(clipper) >= 0 ? 1 : -1;
  let out = subject;
  for (let i = 0; i < clipper.length && out.length > 0; i++) {
    const a = clipper[i]!;
    const b = clipper[(i + 1) % clipper.length]!;
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    if (Math.hypot(ex, ey) < 1e-12) continue;
    const side = (p: V) => sign * (ex * (p[1] - a[1]) - ey * (p[0] - a[0]));
    const inp = out;
    out = [];
    for (let j = 0; j < inp.length; j++) {
      const p = inp[j]!;
      const q = inp[(j + 1) % inp.length]!;
      const sp = side(p);
      const sq = side(q);
      if (sp >= 0) out.push(p);
      if ((sp > 0 && sq < 0) || (sp < 0 && sq > 0)) {
        const t = sp / (sp - sq);
        out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
      }
    }
  }
  return out;
}

/** the biggest rectangle of a given shape (width / height) inside a convex polygon: its middle and height, or null when none fits */
export function biggestRect(poly: V[], ratio: number): { cx: number; cy: number; h: number } | null {
  if (poly.length < 3 || area(poly) < 1e-9) return null;
  let top = 0;
  for (const p of poly) top = Math.max(top, Math.abs(p[0]) / ratio, Math.abs(p[1]));
  let lo = 0;
  let hi = 2 * top + 1e-6;
  let found: { cx: number; cy: number; h: number } | null = null;
  const fits = (h: number): { cx: number; cy: number } | null => {
    const w = ratio * h;
    // the middle of the rectangle may be where the polygon moved by each corner still covers the origin... all four corners inside
    let s: V[] = poly.map((p) => [p[0] - w / 2, p[1] - h / 2]);
    for (const [ox, oy] of [
      [w / 2, -h / 2],
      [w / 2, h / 2],
      [-w / 2, h / 2],
    ] as V[]) {
      s = clipConvex(
        s,
        poly.map((p) => [p[0] - ox, p[1] - oy] as V),
      );
      if (s.length === 0) return null;
    }
    const cx = s.reduce((a, p) => a + p[0], 0) / s.length;
    const cy = s.reduce((a, p) => a + p[1], 0) / s.length;
    return { cx, cy };
  };
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    const c = fits(mid);
    if (c) {
      found = { ...c, h: mid };
      lo = mid;
    } else hi = mid;
  }
  return found;
}

/**
 * The crop that never shows the empty edges of the moved picture, for the part of the file the strip plays. `ratio`:
 * 'media' keeps the shape of the picture, 'current' keeps the shape of the crop as it is now (a square crop stays square).
 * Returns null when the picture moves too far for any crop of that shape to hide it.
 */
export function autoCrop(clip: Clip, sw: number, sh: number, ratio: 'media' | 'current'): Crop | null {
  const st = clip.stab;
  if (!st || st.t.length < 2) return null;
  const c = clip.crop;
  const cw = c ? Math.max(0.02, 1 - c.l - c.r) * sw : sw;
  const ch = c ? Math.max(0.02, 1 - c.t - c.b) * sh : sh;
  const shape = ratio === 'current' ? cw / ch : sw / sh;
  const times = [clip.start, ...st.t.filter((t) => t > clip.start && t < clip.end), clip.end];
  const corners: V[] = [
    [-sw / 2, -sh / 2],
    [sw / 2, -sh / 2],
    [sw / 2, sh / 2],
    [-sw / 2, sh / 2],
  ];
  let poly: V[] = corners;
  for (const t of times) {
    const k = stabAt(clip, t);
    if (!k) continue;
    const cs = Math.cos(k.rot) * k.s;
    const sn = Math.sin(k.rot) * k.s;
    const quad = corners.map(([x, y]) => [cs * x - sn * y + k.x * sw, sn * x + cs * y + k.x * 0 + k.y * sw] as V);
    poly = clipConvex(poly, quad);
    if (poly.length < 3) return null;
  }
  const r = biggestRect(poly, shape);
  if (!r || r.h < 0.1 * sh) return null;
  const h = r.h * 0.998; // a hair inside, so the soft edge of the picture never shows
  const w = shape * h;
  const clamp = (v: number) => Math.max(0, Math.min(0.98, v));
  return {
    l: clamp((r.cx - w / 2 + sw / 2) / sw),
    r: clamp(1 - (r.cx + w / 2 + sw / 2) / sw),
    t: clamp((r.cy - h / 2 + sh / 2) / sh),
    b: clamp(1 - (r.cy + h / 2 + sh / 2) / sh),
  };
}
