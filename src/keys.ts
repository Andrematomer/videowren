import { NO_FX, NO_GRADE } from './layers.ts';
import { NO_AFX } from './audiofx.ts';
import type { Afx, Clip, Crop, Fx, Grade, Key, KeyName, Keys, View, XfKey } from './types.ts';

/** every single value that can be animated, in the order the rows are stacked on the strip */
export const KEY_NAMES: KeyName[] = ['volume', 'opacity', 'brightness', 'contrast', 'saturation', 'warmth', 'hue', 'vignette', 'sharpness', 'pixelate', 'chroma', 'emboss', 'deepfry', 'reverb', 'echo', 'distortion', 'muffle'];

/** the name on a strip row and in the tabs */
export const KEY_LABEL: Record<KeyName | 'xf', string> = {
  xf: 'Transform',
  volume: 'Volume',
  opacity: 'Opacity',
  brightness: 'Brightness',
  contrast: 'Contrast',
  saturation: 'Saturation',
  warmth: 'Warmth',
  hue: 'Hue',
  vignette: 'Vignette',
  sharpness: 'Sharpness',
  pixelate: 'Pixelate',
  chroma: 'Color split',
  emboss: 'Emboss',
  deepfry: 'Deepfry',
  reverb: 'Reverb',
  echo: 'Echo',
  distortion: 'Distortion',
  muffle: 'Muffle',
};

const AFX_KEYS = ['reverb', 'echo', 'distortion', 'muffle'] as const;

const GRADE_KEYS = ['brightness', 'contrast', 'saturation', 'warmth', 'hue'] as const;
const FX_KEYS = ['vignette', 'sharpness', 'pixelate', 'chroma', 'emboss', 'deepfry'] as const;
const ZERO: Crop = { l: 0, t: 0, r: 0, b: 0 };

/** smooth in and out: a key is left slowly, the next one is reached slowly */
export const ease = (u: number): number => u * u * (3 - 2 * u);

function between<T extends { t: number }>(list: T[], t: number): [T, T, number] | T {
  if (t <= list[0]!.t) return list[0]!;
  const last = list[list.length - 1]!;
  if (t >= last.t) return last;
  let i = 1;
  while (list[i]!.t < t) i++;
  const a = list[i - 1]!;
  const b = list[i]!;
  return [a, b, ease((t - a.t) / Math.max(1e-9, b.t - a.t))];
}

/** the value of one animated number at source time t */
export function valueAt(list: Key[], t: number): number {
  const r = between(list, t);
  if (!Array.isArray(r)) return r.v;
  const [a, b, e] = r;
  return a.v + (b.v - a.v) * e;
}

const mix = (a: number, b: number, e: number) => a + (b - a) * e;

/** the placement and crop at source time t */
export function xfAt(list: XfKey[], t: number): { view: View; crop: Crop } {
  const r = between(list, t);
  if (!Array.isArray(r)) return { view: r.view, crop: r.crop };
  const [a, b, e] = r;
  return {
    view: { x: mix(a.view.x, b.view.x, e), y: mix(a.view.y, b.view.y, e), zoom: a.view.zoom > 0 && b.view.zoom > 0 ? a.view.zoom * Math.pow(b.view.zoom / a.view.zoom, e) : mix(a.view.zoom, b.view.zoom, e), rot: mix(a.view.rot, b.view.rot, e) },
    crop: { l: mix(a.crop.l, b.crop.l, e), t: mix(a.crop.t, b.crop.t, e), r: mix(a.crop.r, b.crop.r, e), b: mix(a.crop.b, b.crop.b, e) },
  };
}

const isZeroCrop = (c: Crop) => c.l === 0 && c.t === 0 && c.r === 0 && c.b === 0;

/** the source time that sits at timeline time `tl` (not clamped to the trim: keys are only looked up) */
export const srcTime = (c: Clip, tl: number): number => c.start + (tl - c.at) * c.speed;

/** the timeline time of a source time */
export const tlTime = (c: Clip, src: number): number => c.at + (src - c.start) / c.speed;

export const hasKeys = (c: Clip | undefined): boolean => !!c?.keys && ((c.keys.xf?.length ?? 0) > 0 || KEY_NAMES.some((n) => (c.keys!.p?.[n]?.length ?? 0) > 0));

/** the value of a name read from a clip's static fields */
function staticOf(c: Clip, n: KeyName): number {
  if (n === 'volume') return c.volume;
  if (n === 'opacity') return c.opacity ?? 1;
  if ((GRADE_KEYS as readonly string[]).includes(n)) return (c.grade as Grade | undefined)?.[n as keyof Grade] ?? 0;
  if ((AFX_KEYS as readonly string[]).includes(n)) return (c.afx as Afx | undefined)?.[n as keyof Afx] ?? 0;
  return (c.fx as Fx | undefined)?.[n as keyof Fx] ?? 0;
}

/** a copy of the clip with one value written to its static fields */
function withStatic(c: Clip, n: KeyName, v: number): Clip {
  if (n === 'volume') return { ...c, volume: v };
  if (n === 'opacity') return { ...c, opacity: v >= 0.9995 ? undefined : v };
  if ((GRADE_KEYS as readonly string[]).includes(n)) {
    const g = { ...NO_GRADE, ...c.grade, [n]: v } as Grade;
    return { ...c, grade: g.brightness || g.contrast || g.saturation || g.warmth || g.hue ? g : undefined };
  }
  if ((AFX_KEYS as readonly string[]).includes(n)) {
    const a = { ...NO_AFX, ...c.afx, [n]: v } as Afx;
    return { ...c, afx: a.reverb || a.echo || a.distortion || a.muffle ? a : undefined };
  }
  const f = { ...NO_FX, ...c.fx, [n]: v } as Fx;
  return { ...c, fx: f.vignette || f.sharpness || f.pixelate || f.chroma || f.emboss || f.deepfry ? f : undefined };
}

const cache = new WeakMap<Clip, { tl: number; out: Clip }>();

/** the clip as it looks at timeline time `tl`: animated values are replaced by what the keys give there (the clip itself when nothing is animated) */
export function resolveClip(c: Clip, tl: number): Clip {
  if (!c.keys || !hasKeys(c)) return c;
  const hit = cache.get(c);
  if (hit && hit.tl === tl) return hit.out;
  const t = srcTime(c, tl);
  let out: Clip = c;
  const xf = c.keys.xf;
  if (xf && xf.length) {
    const r = xfAt(xf, t);
    out = { ...out, view: r.view, crop: isZeroCrop(r.crop) ? undefined : r.crop };
  }
  for (const n of KEY_NAMES) {
    const list = c.keys.p?.[n];
    if (list && list.length) out = withStatic(out, n, valueAt(list, t));
  }
  cache.set(c, { tl, out });
  return out;
}

/** the loudness a clip has at timeline time tl */
export const volumeAtTime = (c: Clip, tl: number): number => {
  const list = c.keys?.p?.volume;
  return list && list.length ? Math.max(0, valueAt(list, srcTime(c, tl))) : c.volume;
};

/** true when the clip has sound effects, fixed or animated */
export const hasAfx = (c: Clip): boolean => !!c.afx && (c.afx.reverb > 0 || c.afx.echo > 0 || c.afx.distortion > 0 || c.afx.muffle > 0) || AFX_KEYS.some((n) => (c.keys?.p?.[n]?.length ?? 0) > 0);

/** the sound effects a clip has at timeline time tl */
export const afxAtTime = (c: Clip, tl: number): Afx => resolveClip(c, tl).afx ?? NO_AFX;

/** true when the clip can never be heard (so its sound is not even prepared) */
export const neverLoud = (c: Clip): boolean => {
  const list = c.keys?.p?.volume;
  return list && list.length ? list.every((k) => k.v <= 0) && c.volume <= 0 : c.volume <= 0;
};

/** keys closer than this (source seconds) are the same key */
export const sameKey = (c: Clip, fps: number): number => Math.max(0.5 / Math.max(1, fps), 0.01) * c.speed;

function upsert<T extends { t: number }>(list: T[] | undefined, key: T, eps: number): T[] {
  const out = (list ?? []).filter((k) => Math.abs(k.t - key.t) >= eps);
  out.push(key);
  return out.sort((a, b) => a.t - b.t);
}

/** the key list of a name with one key added or changed at source time t */
function setP(c: Clip, n: KeyName, t: number, v: number, eps: number): Clip {
  const keys: Keys = { ...c.keys, p: { ...c.keys?.p, [n]: upsert(c.keys?.p?.[n], { t, v }, eps) } };
  return { ...c, keys };
}

/**
 * Applies an ordinary change (`view`, `crop`, `volume`, `opacity`, `grade`, `fx`) to a clip. Values that are animated do not
 * change their fixed value: the change is written as a key at source time `t` instead (so moving a slider on an animated value
 * always lands on the animation). Everything else is applied as it comes.
 */
export function applyPatch(c: Clip, patch: Partial<Clip>, t: number, eps: number): Clip {
  if (!c.keys || !hasKeys(c)) return { ...c, ...patch };
  const cur = resolveClip(c, tlTime(c, t));
  const rest: Partial<Clip> = { ...patch };
  let out: Clip = c;
  const xf = c.keys.xf;
  if (xf && xf.length && ('view' in patch || 'crop' in patch)) {
    const view = patch.view ?? cur.view;
    const crop = 'crop' in patch ? (patch.crop ?? ZERO) : (cur.crop ?? ZERO);
    out = { ...out, keys: { ...out.keys, xf: upsert(xf, { t, view: { ...view }, crop: { ...crop } }, eps) } };
    delete rest.view;
    delete rest.crop;
  }
  const next = (n: KeyName): number | undefined => {
    if (n === 'volume') return 'volume' in patch ? patch.volume : undefined;
    if (n === 'opacity') return 'opacity' in patch ? (patch.opacity ?? 1) : undefined;
    if ((GRADE_KEYS as readonly string[]).includes(n)) return 'grade' in patch ? ((patch.grade as Grade | undefined)?.[n as keyof Grade] ?? 0) : undefined;
    if ((AFX_KEYS as readonly string[]).includes(n)) return 'afx' in patch ? ((patch.afx as Afx | undefined)?.[n as keyof Afx] ?? 0) : undefined;
    return 'fx' in patch ? ((patch.fx as Fx | undefined)?.[n as keyof Fx] ?? 0) : undefined;
  };
  const keep: Partial<Record<KeyName, number>> = {};
  for (const n of KEY_NAMES) {
    const animated = (c.keys.p?.[n]?.length ?? 0) > 0;
    const nv = next(n);
    if (!animated || nv === undefined) continue;
    keep[n] = staticOf(c, n); // the fixed value stays as it was
    if (Math.abs(nv - staticOf(cur, n)) > 1e-9) out = setP(out, n, t, nv, eps);
  }
  // what is animated keeps its fixed value inside a changed grade, fx, volume or opacity
  let fin: Clip = { ...out, ...rest };
  for (const n of KEY_NAMES) if (keep[n] !== undefined) fin = withStatic(fin, n, keep[n]!);
  return fin;
}

/** adds a key for a single value at source time t (its present value there), or removes the key that is already there */
export function toggleValueKey(c: Clip, n: KeyName, t: number, eps: number): Clip {
  const list = c.keys?.p?.[n] ?? [];
  const hit = list.find((k) => Math.abs(k.t - t) < eps);
  if (hit) {
    const rest = list.filter((k) => k !== hit);
    // the last key leaves its value behind as the fixed value
    const p = { ...c.keys?.p };
    if (rest.length) p[n] = rest;
    else delete p[n];
    const kept: Clip = rest.length ? c : withStatic(c, n, hit.v);
    return clean({ ...kept, keys: { ...c.keys, p } });
  }
  const cur = resolveClip(c, tlTime(c, t));
  return setP(c, n, t, staticOf(cur, n), eps);
}

/** adds a key for the placement and crop at source time t, or removes the key that is there */
export function toggleXfKey(c: Clip, t: number, eps: number): Clip {
  const list = c.keys?.xf ?? [];
  const hit = list.find((k) => Math.abs(k.t - t) < eps);
  if (hit) {
    const rest = list.filter((k) => k !== hit);
    const base: Clip = rest.length ? c : { ...c, view: { ...hit.view }, crop: isZeroCrop(hit.crop) ? undefined : { ...hit.crop } };
    return clean({ ...base, keys: { ...c.keys, xf: rest.length ? rest : undefined } });
  }
  const cur = resolveClip(c, tlTime(c, t));
  return { ...c, keys: { ...c.keys, xf: upsert(list, { t, view: { ...cur.view }, crop: { ...(cur.crop ?? ZERO) } }, eps) } };
}

/** drops an empty `keys` object */
export function clean(c: Clip): Clip {
  if (!c.keys) return c;
  const p = c.keys.p ? Object.fromEntries(Object.entries(c.keys.p).filter(([, l]) => l && l.length)) : undefined;
  const xf = c.keys.xf && c.keys.xf.length ? c.keys.xf : undefined;
  if (!xf && (!p || Object.keys(p).length === 0)) {
    const { keys: _gone, ...rest } = c;
    void _gone;
    return rest as Clip;
  }
  return { ...c, keys: { ...(xf ? { xf } : {}), ...(p && Object.keys(p).length ? { p } : {}) } };
}

export const hasKeyAt = (list: { t: number }[] | undefined, t: number, eps: number): boolean => !!list?.some((k) => Math.abs(k.t - t) < eps);

/** the animated parts of a clip, in the order their rows are stacked: transform first, then the values */
export function animatedRows(c: Clip): ('xf' | KeyName)[] {
  const rows: ('xf' | KeyName)[] = [];
  if (c.keys?.xf?.length) rows.push('xf');
  for (const n of KEY_NAMES) if (c.keys?.p?.[n]?.length) rows.push(n);
  return rows;
}

/** the source times of the keys of one row */
export function rowTimes(c: Clip, row: 'xf' | KeyName): number[] {
  return row === 'xf' ? (c.keys?.xf ?? []).map((k) => k.t) : (c.keys?.p?.[row] ?? []).map((k) => k.t);
}

/** every key time of a clip (source seconds), each once */
export function allKeyTimes(c: Clip): number[] {
  const s = new Set<number>();
  for (const r of animatedRows(c)) for (const t of rowTimes(c, r)) s.add(t);
  return [...s].sort((a, b) => a - b);
}

/** cuts the keys at source time `cut` into the part before and the part after; both keep the animation's value at the cut */
export function splitKeys(c: Clip, cut: number): [Keys | undefined, Keys | undefined] {
  if (!c.keys || !hasKeys(c)) return [undefined, undefined];
  const left: Keys = {};
  const right: Keys = {};
  const xf = c.keys.xf;
  if (xf && xf.length) {
    const at = xfAt(xf, cut);
    const edge: XfKey = { t: cut, view: at.view, crop: at.crop };
    left.xf = [...xf.filter((k) => k.t < cut), edge];
    right.xf = [edge, ...xf.filter((k) => k.t > cut)];
  }
  for (const n of KEY_NAMES) {
    const list = c.keys.p?.[n];
    if (!list || !list.length) continue;
    const edge: Key = { t: cut, v: valueAt(list, cut) };
    (left.p ??= {})[n] = [...list.filter((k) => k.t < cut), edge];
    (right.p ??= {})[n] = [edge, ...list.filter((k) => k.t > cut)];
  }
  return [left, right];
}
