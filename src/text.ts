import type { TextLayout } from './types.ts';

/** Renders a piece of text into a transparent picture, so it can be placed like any other picture. */
export const TEXT_COLORS = ['#ffffff', '#f6d04d', '#ff5d5d', '#6ee7a8', '#6db3ff', '#000000'] as const;

export const TEXT_FONTS: { key: string; name: string; css: string; weight: number }[] = [
  { key: 'sans', name: 'Sans', css: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif', weight: 700 },
  { key: 'serif', name: 'Serif', css: 'Georgia, "Times New Roman", Times, serif', weight: 700 },
  { key: 'mono', name: 'Mono', css: 'ui-monospace, "SF Mono", Menlo, Consolas, "Courier New", monospace', weight: 700 },
  { key: 'impact', name: 'Impact', css: 'Impact, "Haettenschweiler", "Arial Narrow Bold", "Arial Black", sans-serif', weight: 400 },
  { key: 'round', name: 'Rounded', css: 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Varela Round", Nunito, system-ui, sans-serif', weight: 800 },
  { key: 'hand', name: 'Handwritten', css: '"Bradley Hand", "Segoe Print", "Comic Sans MS", "Chalkboard SE", cursive', weight: 700 },
];

export interface TextLook {
  color: string;
  font: string;
  outline: string;
  width: number;
}

/** the outline color that reads best on a text color */
export const autoOutline = (color: string): string => (color.toLowerCase() === '#000000' ? '#ffffff' : '#000000');

/** Longest side, in pixels, that a text picture may have: big enough to stay sharp when scaled up, small enough to be cheap. */
const TEXT_MAX_SIDE = 3072;

export async function renderText(
  text: string,
  color: string,
  fontKey = 'sans',
  outline = autoOutline(color),
  outlineWidth = 14,
  layout: TextLayout = {},
  /** a quick, small picture for a change that is still going on: not packed as a file (its `blob` is empty) */
  draft = false,
): Promise<{ blob: Blob; bitmap: ImageBitmap; width: number; height: number; scale: number; box: { l: number; t: number; r: number; b: number } }> {
  const paras = text.split('\n').map((l) => l.trimEnd());
  while (paras.length > 1 && paras[paras.length - 1] === '') paras.pop();
  const f = TEXT_FONTS.find((x) => x.key === fontKey) ?? TEXT_FONTS[0]!;
  const fs = Math.max(8, Math.min(600, layout.size ?? 120));
  const font = `${f.weight} ${fs}px ${f.css}`;
  const probe = document.createElement('canvas').getContext('2d')!;
  probe.font = font;
  probe.textBaseline = 'middle';
  probe.textAlign = 'left';
  const letter = layout.letter ?? 0;
  const alignRaw = layout.align ?? 'center';
  // "justify" (older projects) = stretched rows, the last row of each paragraph on the left
  const align = alignRaw === 'justify' ? 'justify-left' : alignRaw;
  const justified = align.startsWith('justify');
  /** where a row that is not stretched sits */
  const rest = align === 'justify-center' ? 'center' : align === 'justify-right' ? 'right' : align === 'center' || align === 'right' ? align : 'left';
  const lineH = fs * 1.25 * Math.max(0.3, layout.line ?? 1);
  const pad = 50 + Math.ceil(outlineWidth / 2);
  const chars = (l: string) => Array.from(l);
  /** the width of a line with the letter spacing */
  const wid = (l: string): number => {
    if (!letter) return probe.measureText(l).width;
    const cs = chars(l);
    return cs.reduce((n, ch) => n + probe.measureText(ch).width, 0) + letter * Math.max(0, cs.length - 1);
  };

  // the lines: as typed, or wrapped into the box
  interface Row {
    s: string;
    /** last row of its paragraph: not stretched by the "justify" modes, except "justify all" */
    end: boolean;
  }
  let rows: Row[];
  let innerW: number;
  let innerH = 0;
  const fixed = layout.box;
  if (fixed) {
    innerW = Math.max(40, fixed.w);
    innerH = Math.max(40, fixed.h);
    rows = [];
    for (const para of paras) {
      if (!para.trim()) {
        rows.push({ s: '', end: true });
        continue;
      }
      let cur = '';
      const flush = (end: boolean) => {
        rows.push({ s: cur.trimEnd(), end });
        cur = '';
      };
      for (const word of para.split(/ +/)) {
        const tryS = cur ? `${cur} ${word}` : word;
        if (wid(tryS) <= innerW) {
          cur = tryS;
          continue;
        }
        if (cur) flush(false);
        if (wid(word) <= innerW) {
          cur = word;
          continue;
        }
        // a word wider than the box breaks between letters
        for (const ch of chars(word)) {
          if (cur && wid(cur + ch) > innerW) flush(false);
          cur += ch;
        }
      }
      if (cur) flush(true);
      else if (rows.length) rows[rows.length - 1]!.end = true;
    }
    // what does not fit is cut off, and the last row shows it with an ellipsis
    const cap = Math.max(1, Math.floor((innerH + 1e-6) / lineH));
    if (rows.length > cap) {
      rows = rows.slice(0, cap);
      let last = rows[cap - 1]!.s.trimEnd();
      while (last && wid(last + '…') > innerW) last = chars(last).slice(0, -1).join('').trimEnd();
      rows[cap - 1] = { s: last + '…', end: true };
    }
  } else {
    rows = paras.map((s) => ({ s, end: false }));
    rows[rows.length - 1]!.end = true;
    innerW = Math.max(40, ...rows.map((r) => wid(r.s)));
  }
  const blockH = rows.length * lineH;
  if (!fixed) innerH = blockH;

  const uw = Math.ceil(innerW + pad * 2);
  const uh = Math.ceil(innerH + pad * 2);
  const scale = Math.max(0.5, Math.min(draft ? 1 : 3, TEXT_MAX_SIDE / Math.max(uw, uh)));
  const width = Math.max(2, Math.round(uw * scale));
  const height = Math.max(2, Math.round(uh * scale));
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const g = c.getContext('2d')!;
  g.scale(width / uw, height / uh);
  g.font = font;
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  const y0 = pad; // a fixed text box lays its rows from the top

  /** draws one piece of a line starting at x (with the outline first) */
  const piece = (s: string, x: number, y: number) => {
    const put = (draw: (t: string, px: number, py: number) => void) => {
      if (!letter) return draw(s, x, y);
      let px = x;
      for (const ch of chars(s)) {
        draw(ch, px, y);
        px += g.measureText(ch).width + letter;
      }
    };
    if (outlineWidth > 0) {
      g.lineWidth = outlineWidth;
      g.strokeStyle = outline;
      put((t, px, py) => g.strokeText(t, px, py));
    }
    g.fillStyle = color;
    put((t, px, py) => g.fillText(t, px, py));
  };

  // where the ink really is (letters like l and y reach further than a, e, m), outline included
  let x0 = uw;
  let x1 = 0;
  let iy0 = uh;
  let iy1 = 0;
  const half = outlineWidth / 2;
  rows.forEach((r, i) => {
    const y = y0 + lineH * i + lineH / 2;
    const w = wid(r.s);
    const stretch = justified && (align === 'justify-all' || !r.end) && r.s.includes(' ');
    let x = pad;
    if (!stretch) x = rest === 'center' ? pad + (innerW - w) / 2 : rest === 'right' ? pad + innerW - w : pad;
    if (stretch) {
      // justified: the spaces take what is left of the line
      const words = r.s.split(/ +/);
      const used = words.reduce((n, wd) => n + wid(wd), 0);
      const gap = (innerW - used) / (words.length - 1);
      let px = pad;
      for (const wd of words) {
        piece(wd, px, y);
        px += wid(wd) + gap;
      }
    } else if (r.s) piece(r.s, x, y);
    if (!r.s.trim()) return;
    const m = probe.measureText(r.s);
    const plain = !letter && !stretch;
    x0 = Math.min(x0, (plain ? x - m.actualBoundingBoxLeft : x) - half);
    x1 = Math.max(x1, (plain ? x + m.actualBoundingBoxRight : stretch ? pad + innerW : x + w) + half);
    iy0 = Math.min(iy0, y - m.actualBoundingBoxAscent - half);
    iy1 = Math.max(iy1, y + m.actualBoundingBoxDescent + half);
  });
  const blob = draft ? new Blob([], { type: 'image/png' }) : await new Promise<Blob>((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('no picture'))), 'image/png'));
  const bitmap = await createImageBitmap(draft ? c : blob);
  let box: { l: number; t: number; r: number; b: number };
  if (fixed) {
    // a text box: the transform box is the box itself
    box = { l: pad / uw, t: pad / uh, r: pad / uw, b: pad / uh };
  } else {
    const ok = x1 > x0 && iy1 > iy0;
    box = ok ? { l: Math.max(0, x0 / uw), t: Math.max(0, iy0 / uh), r: Math.max(0, 1 - x1 / uw), b: Math.max(0, 1 - iy1 / uh) } : { l: 0, t: 0, r: 0, b: 0 };
  }
  return { blob, bitmap, width, height, scale: width / uw, box };
}

/** A small flat picture of one color (a "color" clip); it is scaled up to cover the canvas. */
export async function renderSolid(color: string, width = 64, height = 64): Promise<{ blob: Blob; bitmap: ImageBitmap; width: number; height: number }> {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const g = c.getContext('2d')!;
  g.fillStyle = color;
  g.fillRect(0, 0, width, height);
  const blob = await new Promise<Blob>((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('no picture'))), 'image/png'));
  return { blob, bitmap: await createImageBitmap(blob), width, height };
}
