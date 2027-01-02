import { ringStart } from '../holdring.ts';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { createPortal } from 'preact/compat';
import { keyOf } from '../bake.ts';
import { engine } from '../engine.ts';
import { thumbUrl } from '../media.ts';
import { dismiss as dismissHud, endFine, fineValue, hold, release as releaseHud, say, startFine } from '../hud.ts';
import { SIDE_BAR, SIDE_TABS, useSide } from '../layout.ts';
import { cancelExport } from '../exportRun.ts';
import { copyClips, hasCopied, pasteCopied, optimizeWithFeedback, pasteClipboard, deleteClip, deselect, duplicateClip, duplicateShift, getState, groupOf, insideClip, moveClipTo, moveMulti, redo, removeGap, removeLane, resetClips, stackClips, selectClip, keyHere, hasTransform, set, setMulti, splitAtPlayhead, toast, toggleMulti, toggleXfPicked, undo, updateClip, useStore } from '../store.ts';
import { KEY_LABEL, allKeyTimes, animatedRows, hasKeyAt, hasKeys, rowTimes, sameKey, srcTime, tlTime } from '../keys.ts';
import { PEAKS_PER_SEC } from '../wave.ts';
import { MIN_CLIP, activeAt, optimizeLanes, clipDuration, clipEnd, fmtTime, fmtTimecode, gapAt, laneRemovable, stackTracks, totalOf } from '../timeline.ts';
import type { Clip, MediaInfo } from '../types.ts';
import { aim, showDropPreview, whereAt } from '../dropAim.ts';
import { endTake, playTake, recordingSeconds } from '../recorder.ts';
import { fitFill } from './Preview.tsx';
import { Pie } from './Pie.tsx';
import { ArrowLeft, ArrowRight, DiamondIcon, ReplaceIcon, Maximize, Copy, GapH, Pause, PasteIcon, Play, Redo, RotateL, Simplify, Trash, Undo, VolumeOff, VolumeOn, Close, ZoomIn, ZoomOut } from './icons.tsx';
import { haptic, hapticDouble, snapTicker } from '../haptic.ts';
import { outputSize } from '../geometry.ts';
import { isFirst } from '../pointer.ts';

const HOLD_MS = 350; // hold a strip this long (without moving) to pick it up
const WOBBLE = 10;
const EDGE = 44; // px from the edge of the timeline where dragging starts to scroll it
const ROW0 = 38;
/** a row of animated values (edit mode) is this much of a normal row tall */
const KROW = 0.5;
/** a row of keyframes is always this high, whatever the strip height of the settings is (the labels in it have to stay readable) */
const KH = Math.round(ROW0 * KROW);
const GAP = 4;
/** a strip carried outside the lanes: a free card at a place on screen */
interface CarryCard {
  id: string;
  mediaId: string;
  x: number;
  y: number;
  w: number;
  h: number;
  lead: boolean;
}
const DROP_LABEL: Record<string, string> = { replace: 'Replace', delete: 'Delete', duplicate: 'Duplicate', reset: 'Reset' };

/**
 * Buttons that belong together share one capsule. The one being pressed pulls the capsule towards its own side: that end swells and the other
 * end narrows (a middle button just swells the whole capsule). The data attribute is set straight on the element, so a tap costs no render.
 */
function BarGroup({ label, two, children }: { label: string; two?: boolean; children: preact.ComponentChildren }) {
  const pressDown = (e: PointerEvent) => {
    const g = e.currentTarget as HTMLElement;
    const b = (e.target as Element).closest('button') as HTMLButtonElement | null;
    if (!b || b.disabled || b.parentElement !== g) return;
    const kids = [...g.children];
    const i = kids.indexOf(b);
    // the long side of the capsule sets how deep the lean is (the same lean on a short capsule and a long one)
    g.style.setProperty('--gl', `${Math.max(g.offsetWidth, g.offsetHeight)}px`);
    const which = i === 0 ? 'first' : i === kids.length - 1 ? 'last' : 'mid';
    g.dataset.origin = which; // stays after the release: the swell shrinks back around the same end
    g.dataset.press = which;
    const t0 = performance.now();
    const end = () => {
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      // a quick tap still shows the swell
      setTimeout(() => delete g.dataset.press, Math.max(0, 120 - (performance.now() - t0)));
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };
  return (
    <div class={`tl-grp ${two ? 'two' : ''}`} role="group" aria-label={label} onPointerDown={pressDown}>
      {children}
    </div>
  );
}

/**
 * While a strip is carried the middle bar is gone; its four places to let go of the strip sit on the preview instead, as round outlined buttons in
 * the lower part of it (each button is a square place to let go that touches the next one, so no gap between them shows the hint) (like the delete button of an Instagram story). The one under the finger grows. The layer follows the preview on every frame
 * (the panes slide while the timeline grows), and the buttons are found by the timeline with elementFromPoint.
 */
function DropTargets({ opt, noReplace }: { opt: string | null; noReplace: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    let raf = 0;
    const place = () => {
      const el = box.current;
      const stage = document.querySelector('.stage');
      if (el && stage) {
        const r = stage.getBoundingClientRect();
        el.style.left = `${r.left}px`;
        el.style.top = `${r.top}px`;
        el.style.width = `${r.width}px`;
        el.style.height = `${r.height}px`;
        // in the left-right layout (the middle bar is a column) the four circles stand in a column at the right edge of the preview, like the bar;
        // otherwise they sit side by side at the bottom, smaller when the preview is narrow
        const vert = !!document.querySelector('.app.side');
        el.classList.toggle('vert', vert);
        el.style.setProperty('--dsz', `${Math.round(Math.max(34, Math.min(54, vert ? (r.height - 70) / 5.4 : (r.width - 56) / 5.3)))}px`);
      }
      raf = requestAnimationFrame(place);
    };
    place();
    return () => cancelAnimationFrame(raf);
  }, []);
  const items: [string, preact.JSX.Element][] = [
    ['replace', <ReplaceIcon />],
    ['delete', <Trash />],
    ['duplicate', <Copy />],
    ['reset', <RotateL />],
  ];
  return createPortal(
    <div class="drop-layer" ref={box}>
      <div class="drop-hint">{opt ? DROP_LABEL[opt] : 'Drag here'}</div>
      <div class="drop-row" role="presentation">
        {items.map(([key, icon]) => (
          <div key={key} data-drop={key} title={DROP_LABEL[key]} class={`drop-opt ${key === 'delete' ? 'danger' : ''} ${opt === key ? 'on' : ''} ${key === 'replace' && noReplace ? 'off' : ''}`}>
            <span class="drop-dot">{icon}</span>
          </div>
        ))}
      </div>
    </div>,
    document.body,
  );
}
const RULER = 22;
const SNAP_PX = 8;
const MIN_PPS = 0.5; // about ten minutes across a phone screen
const MAX_PPS = 300;

interface Move {
  index: number;
  at: number;
  track: number;
  /** top of the strip in timeline pixels: follows the finger smoothly, the lane is only chosen on release */
  top: number;
  /** the edge of another strip (or the yellow line) it is lined up with, shown as a guide */
  guide: number | null;
}
interface Trim {
  index: number;
  at: number;
  start: number;
  end: number;
}

const isAudio = (m: MediaInfo | undefined) => m?.kind === 'audio';
/** a video (a media without a kind is one): the only strips with frames inside to show while an edge or the picture is slid */
const isVid = (m: MediaInfo | undefined) => !!m && (m.kind === undefined || m.kind === 'video');

/**
 * The lanes shown, top to bottom. Picture and video lanes count up from lane 0, sound lanes down from
 * -1. One empty lane is open beyond the last used one on each side, so a clip cannot get lost far away.
 */
export function lanesFor(clips: Clip[], extra = { hi: 0, lo: 0 }): number[] {
  // only the lanes between the first and the last strip, plus one free lane on each side (more while a strip is being held out there)
  let hi = clips.length ? -Infinity : 0;
  let lo = clips.length ? Infinity : 0;
  for (const c of clips) {
    hi = Math.max(hi, c.track);
    lo = Math.min(lo, c.track);
  }
  const out: number[] = [];
  for (let t = hi + 1 + extra.hi; t >= lo - 1 - extra.lo; t--) out.push(t);
  return out;
}

/**
 * The timeline. The yellow line is fixed; the timeline scrolls under it, and the position is wherever
 * the line is. Lanes higher up are drawn on top of the ones below; sound lives on the lanes under lane
 * 1. Tap a strip to select it (tap it again for its options). Hold a strip until it lifts, then drag it
 * in time or between lanes. A selected strip has handles on both ends: drag them to trim. Pinch to zoom.
 */
/** only strips that have a running time (video, sound) can slide their content: pictures, text and colors have none */
const slippable = (m: { kind?: string; text?: unknown; solid?: unknown } | undefined): boolean => !!m && m.kind !== 'image' && m.text === undefined && m.solid === undefined;

/** the middle bar while the microphone is on: what is happening, and how long the take is */
function RecNote() {
  const recording = useStore((s) => s.recording);
  const [, tick] = useState(0);
  useEffect(() => {
    const i = window.setInterval(() => tick((n) => n + 1), 100);
    return () => window.clearInterval(i);
  }, []);
  const sec = recordingSeconds();
  return (
    <div class="rec-note" role="status">
      <span class={`rec-dot ${recording ? '' : 'off'}`} />
      Recording
      <span class="num">{fmtTime(recording ? sec : 0, 1)}</span>
    </div>
  );
}

/** while the video is made, the middle bar is only this: how far it is, and a button to stop */
function ExportNote() {
  const p = useStore((s) => s.exportProgress);
  const pct = p ? Math.min(100, Math.floor((p.frame / Math.max(1, p.frames)) * 100)) : 0;
  const text = p && p.parts > 1 ? `File ${p.part} of ${p.parts} · ${pct}%` : `Rendering · ${pct}%`;
  return (
    <div class="export-note" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Export progress">
      <div class="export-bar">
        <i style={{ width: `${pct}%`, '--p': `${pct}%` } as Record<string, string>} />
        <span class="num">{text}</span>
      </div>
      <button class="export-cancel" onClick={cancelExport} aria-label="Cancel export">
        <Close />
        <span>Cancel</span>
      </button>
    </div>
  );
}

export function Timeline() {
  const clips = useStore((s) => s.project.clips);
  const media = useStore((s) => s.project.media);
  const selected = useStore((s) => s.selected);
  const playhead = useStore((s) => s.playhead);
  const playing = useStore((s) => s.playing);
  const micOn = useStore((s) => s.micOn);
  const carrying = useStore((s) => s.carrying);
  const dragMax = useRef(0);
  const recording = useStore((s) => s.recording);
  const progress = useStore((s) => s.proxyProgress);
  const gap = useStore((s) => s.gap);
  const handles = useStore((s) => s.handles);
  const fps = useStore((s) => s.project.settings.fps);
  const timeShow = useStore((s) => s.prefs.timeShow);
  const exporting = useStore((s) => s.exporting);
  const multi = useStore((s) => s.multi);
  const waves = useStore((s) => s.waves);
  const bakes = useStore((s) => s.bakeProgress);
  const canUndo = useStore((s) => s.canUndo);
  const canRedo = useStore((s) => s.canRedo);
  const hasSel = selected >= 0 && !!clips[selected];
  // cheap (a pass over the strips), so it is worked out whenever they change: Simplify is greyed out when there is nothing left to tighten
  const [pps, setPps] = useState(36); // pixels per second
  const [move, setMove] = useState<Move | null>(null);
  const [trim, setTrim] = useState<Trim | null>(null);
  // edit mode: dragging the picked strip sideways slides the picture inside it (the strip keeps its place and length)
  const slipRef = useRef<{ id: number; i: number; x0: number; y0: number; base: { start: number; end: number }; active: boolean; cur: { start: number; end: number }; lx: number; fine: boolean; ax: number } | null>(null);
  const [slip, setSlip] = useState<number | null>(null);
  const slipTimer = useRef(0);
  const [viewW, setViewW] = useState(360);
  const [viewL, setViewL] = useState(0); // where the left edge of the timeline is on the screen
  const pinX = useRef<number | null>(null); // left-right layout, a strip is carried: the screen place of the yellow line when it was picked up
  const scroller = useRef<HTMLDivElement>(null);
  const st = useRef<{ id: number; i: number; x0: number; y0: number; x: number; y: number; at0: number; track0: number; scroll0: number; scrollTop0: number; timer: number; active: boolean; raf: number; grab?: number; edge?: 'top' | 'bottom' | null; edgeAt?: number; stage?: boolean; pvAt?: number; opt?: string | null; toast?: string } | null>(null);
  const swallow = useRef(false);

  const prefRow = useStore((s) => s.prefs.rowScale);
  const side = useSide();
  const rowAuto = useStore((s) => s.prefs.rowAuto);
  const [viewH, setViewH] = useState(200);
  /** the lane a carried strip was picked from, and where the finger was on it: the room that opens up keeps that lane under the finger */
  const anchor = useRef<{ track: number; y: number; frac: number } | null>(null);
  const [vTop, setVTop] = useState(0); // the top of the timeline on screen (it moves while the panes change size)
  const [ext, setExt] = useState({ hi: 0, lo: 0 });
  // while a strip is carried the layout is frozen as it was when the panes settled: every lane keeps its size, and the whole stack slides with `vOff`
  // (a finger held at the top or bottom edge keeps sliding it), with as many free lanes as the room needs. Nothing steps, nothing is animated.
  const carryL = useRef<{ top0: number; hi0: number; lo0: number; n0: number; ROW: number } | null>(null);
  const [frozen, setFrozen] = useState(false);
  const [vOff, setVOff] = useState(0);
  const frozenRef = useRef(false);
  frozenRef.current = frozen;
  const extRef = useRef(ext);
  extRef.current = ext;
  // files dragged in from outside open lanes the same way a held strip does (App.tsx sends these)
  useEffect(() => {
    const more = (e: Event) => {
      const side = (e as CustomEvent<string>).detail;
      if (side === 'reset') return setExt({ hi: 0, lo: 0 });
      setExt((x) => (side === 'top' ? { ...x, hi: x.hi + 1 } : { ...x, lo: x.lo + 1 }));
      if (side === 'bottom') requestAnimationFrame(() => requestAnimationFrame(() => scroller.current && (scroller.current.scrollTop = scroller.current.scrollHeight)));
    };
    window.addEventListener('pc-lanes', more);
    return () => window.removeEventListener('pc-lanes', more);
  }, []);
  // files dragged in from outside: where they would land is drawn as yellow outlines (App.tsx sends the finger position)
  const [ghosts, setGhosts] = useState<{ track: number; at: number; dur: number }[]>([]);
  useEffect(() => {
    const D = 3; // the length of an outline: the real length is only known after the files are read
    let was = '';
    const prev = (e: Event) => {
      const d = (e as CustomEvent<{ x: number; y: number; kinds: boolean[]; durs?: number[]; mode: 'lane' | 'stage'; quiet?: boolean } | null>).detail;
      const el = scroller.current;
      const L = live.current;
      if (!d || !el) {
        aim.value = null;
        setGhosts([]);
        if (was === 'stage') setExt({ hi: 0, lo: 0 }); // the fingers left the preview: the lanes that were opened for it close again
        was = '';
        return;
      }
      if (was === 'stage' && d.mode === 'lane') setExt({ hi: 0, lo: 0 });
      was = d.mode;
      const pseudo = (track: number, at: number, len = D): Clip => ({ id: '', mediaId: '', start: 0, end: len, speed: 1, view: { x: 0, y: 0, zoom: 1, rot: 0 }, volume: 1, keepPitch: true, at, track });
      if (d.mode === 'stage') {
        // over the preview: every file starts at the yellow line on its own layer (open lanes are added as needed)
        aim.value = null;
        const placed: Clip[] = [];
        for (const base of [0, -1]) {
          const idx = d.kinds.map((a, i) => (a === (base === -1) ? i : -1)).filter((i) => i >= 0);
          const tr = stackTracks(L.clips, idx.map((i) => ({ at: L.playhead, dur: d.durs?.[i] ?? D })), base);
          idx.forEach((i, k) => placed.push(pseudo(tr[k]!, L.playhead, d.durs?.[i] ?? D)));
        }
        const top = Math.max(...placed.map((c) => c.track), lanesFor(L.clips)[0]!);
        const bottom = Math.min(...placed.map((c) => c.track), lanesFor(L.clips).at(-1)!);
        const baseTop = lanesFor(L.clips)[0]!;
        const baseBottom = lanesFor(L.clips).at(-1)!;
        if (!d.quiet) setExt((x) => {
          const n = { hi: Math.max(0, top - baseTop), lo: Math.max(0, baseBottom - bottom) };
          return n.hi === x.hi && n.lo === x.lo ? x : n;
        });
        setGhosts(placed.map((c) => ({ track: c.track, at: c.at, dur: c.end })));
        return;
      }
      // over a lane: the first file starts under the finger (snapping to strip edges and the yellow line), the rest follow it
      const r = el.getBoundingClientRect();
      const yy = d.y - r.top + el.scrollTop;
      let row = 0;
      for (let i = 0; i < L.tops.length; i++) if (yy >= L.tops[i]!) row = i;
      const track = L.lanes[row];
      if (track === undefined) {
        aim.value = null;
        setGhosts([]);
        return;
      }
      let at = Math.max(0, (d.x - r.left + el.scrollLeft - L.padL) / L.pps);
      const near = 12 / L.pps;
      let best = near;
      for (const t of [0, L.playhead, ...L.clips.flatMap((c) => [c.at, clipEnd(c)])]) {
        if (Math.abs(t - at) < best) (best = Math.abs(t - at)), (at = t);
      }
      at = Math.round(at * 100) / 100;
      aim.value = { track, at };
      let cursor = at;
      const group = d.kinds.map((_, i) => {
        const len = d.durs?.[i] ?? D;
        const c = pseudo(track, cursor, len);
        cursor += len;
        return c;
      });
      const dir = track >= 0 ? 1 : -1;
      const clash = (t: number) => group.some((g) => L.clips.some((o) => o.track === t && g.at < clipEnd(o) - 1e-6 && o.at < g.at + g.end - 1e-6));
      let t = track;
      for (let i = 0; i < 200 && clash(t); i++) t += dir;
      setGhosts(group.map((g) => ({ track: t, at: g.at, dur: g.end })));
    };
    window.addEventListener('pc-drop-preview', prev);
    return () => window.removeEventListener('pc-drop-preview', prev);
  }, []);
  // a finger held at the left or right edge while the card from the Import tab is carried scrolls the timeline, like moving a strip
  useEffect(() => {
    let last: { x: number; fx?: number } | null = null;
    let raf = 0;
    let redo = false;
    const tick = () => {
      raf = 0;
      const el = scroller.current;
      if (!last || !el) return;
      const r = el.getBoundingClientRect();
      let vx = 0;
      const fx = last.fx ?? last.x; // the finger decides, not the aim that sits up and to the left of it
      const Z = EDGE + 20; // a wider zone than for a strip: a thumb carrying the card rarely gets to the very edge
      if (fx < r.left + Z) vx = -Math.ceil(Math.min(1.5, (r.left + Z - fx) / Z) * 16);
      else if (fx > r.right - Z) vx = Math.ceil(Math.min(1.5, (fx - (r.right - Z)) / Z) * 16);
      if (vx) {
        el.scrollLeft += vx;
        redo = true; // the outlines are worked out again for the new scroll position
        window.dispatchEvent(new CustomEvent('pc-drop-preview', { detail: last }));
        redo = false;
      }
      raf = requestAnimationFrame(tick);
    };
    const on = (e: Event) => {
      if (redo) return;
      last = (e as CustomEvent<{ x: number; fx?: number } | null>).detail;
      if (!last) return void (cancelAnimationFrame(raf), (raf = 0));
      if (!raf) raf = requestAnimationFrame(tick);
    };
    window.addEventListener('pc-drop-preview', on);
    return () => {
      window.removeEventListener('pc-drop-preview', on);
      cancelAnimationFrame(raf);
    };
  }, []);
  const fz = frozen && carrying === 'strip' && !!carryL.current;
  const RG_ = fz ? carryL.current!.ROW + GAP : 1;
  const extUse = fz
    ? {
        hi: Math.min(60, Math.max(ext.hi, carryL.current!.hi0 + Math.ceil((carryL.current!.top0 + vOff - RULER) / RG_))),
        lo: Math.min(60, Math.max(ext.lo, carryL.current!.lo0 + Math.ceil((viewH + GAP - carryL.current!.top0 - vOff) / RG_) - carryL.current!.n0)),
      }
    : ext;
  const lanes = lanesFor(clips, extUse);
  // edit mode with animated values: the layer of the picked strip grows to one row per animated value, and the other layers give way
  const selClip = selected >= 0 ? clips[selected] : undefined;
  const editing = handles && multi.length === 0 && !!selClip && !move && !carrying && !recording;
  const selRows = editing && selClip ? animatedRows(selClip) : [];
  const used = new Set(clips.map((c) => c.track));
  // the free lanes at the top and bottom (where a strip can be dropped to start a new layer) are lanes of full size, but only as much of them
  // is on screen as the room allows (half of one at the least); the rest of the room is filled with more lanes the same way, so nothing is left empty
  const isBuf = (row: number): boolean => !fz && lanes.length > 2 && !used.has(lanes[row]!) && (row === 0 || row === lanes.length - 1);
  /** the layer of the strip whose keys are shown has a height of its own (in pixels), the others scale */
  const fixedH = (row: number): number | null => {
    const t = lanes[row]!;
    return editing && selClip && t === selClip.track && selRows.length > 1 ? Math.max(ROW0, selRows.length * KH) : null;
  };
  const units: number[] = lanes.map((_, r) => (fixedH(r) === null ? 1 : 0));
  const fixedPx = lanes.reduce((a, _, r) => a + (fixedH(r) ?? 0), 0);
  const coreUnits = units.reduce((a, u, r) => a + (isBuf(r) ? 0 : u), 0);
  const coreCount = lanes.reduce((a, _, r) => a + (isBuf(r) ? 0 : 1), 0);
  const avail = viewH - RULER - 6;
  // auto: every lane in use fits the height of the timeline, with half a lane of free room on both sides (between half and double the normal height)
  const autoScale = Math.min(2, Math.max(0.5, ((avail - (coreCount + 1) * GAP - fixedPx) / (coreUnits + 1)) / ROW0));
  const rowScale = rowAuto ? autoScale : prefRow;
  const ROW = fz ? carryL.current!.ROW : Math.round(ROW0 * rowScale);
  const laneH = lanes.map((_, r) => fixedH(r) ?? ROW);
  let coreH = 0;
  lanes.forEach((_, r) => {
    if (!isBuf(r)) coreH += laneH[r]! + GAP;
  });
  const fit = !fz && lanes.length > 2 && coreH <= avail; // everything in use is on screen: centred, no scrolling
  const tops: number[] = [];
  if (fz) {
    const F = carryL.current!;
    const y0 = F.top0 + vOff - (extUse.hi - F.hi0) * RG_;
    lanes.forEach((_, r) => tops.push(y0 + r * RG_));
  } else {
    const topBuf = isBuf(0) ? ROW + GAP : 0;
    let y0 = RULER; // where the first lane in use starts
    if (fit) {
      y0 = RULER + (avail - coreH) / 2;
      // carrying a strip: the room grows under the finger, so the lane it was picked on stays where the finger is
      const an = anchor.current;
      const ar = an ? lanes.indexOf(an.track) : -1;
      if (an && ar >= 0 && carrying === 'strip') {
        let off = 0;
        for (let r = 0; r < ar; r++) if (!isBuf(r)) off += laneH[r]! + GAP;
        y0 = an.y - vTop - an.frac * laneH[ar]! - off;
        y0 = Math.max(RULER, Math.min(RULER + avail - coreH, y0));
      }
      y0 = Math.round(y0);
    } else y0 = RULER + topBuf;
    let y = y0 - topBuf;
    for (const h of laneH) (tops.push(y), (y += h + GAP));
  }
  const total = totalOf(clips);
  const normalPad = Math.round(viewW / 4); // the yellow line sits a quarter of the way in
  // Left-right layout: carrying a strip takes the bars away and the timeline grows to the left, but the yellow line (and the strips) must not move on the screen:
  // it keeps the place it had when the strip was picked up, until the timeline is back to its normal size
  if (side && carrying === 'strip' && pinX.current == null) pinX.current = viewL + normalPad;
  let padL = normalPad;
  if (pinX.current != null) {
    padL = Math.max(0, Math.round(pinX.current - viewL));
    if (carrying !== 'strip' && Math.abs(padL - normalPad) <= 1) (pinX.current = null), (padL = normalPad);
  }
  // the end of the timeline follows an edge that is being pulled out, so there is room to scroll after it
  const trimEnd = trim && clips[trim.index] ? trim.at + (trim.end - trim.start) / clips[trim.index]!.speed : 0;
  const ghostEnd = ghosts.reduce((m, g) => Math.max(m, g.at + g.dur), 0);
  // while something is carried the end never moves back (the timeline would jump under the finger when it is pulled back from a far place)
  dragMax.current = carrying ? Math.max(dragMax.current, ghostEnd) : 0;
  const extent = Math.max(total, trimEnd, dragMax.current, recording ? playhead + 5 : 0, move ? move.at + (clips[move.index] ? clipDuration(clips[move.index]!) : 0) : 0);
  const width = extent * pps + viewW;
  const height = fit || fz ? viewH : (tops.length ? tops[tops.length - 1]! + laneH[laneH.length - 1]! + GAP : RULER) + 6;
  const live = useRef({ clips, pps, lanes, playhead, media, padL, height, width, ROW, extent, tops, laneH, fit });
  live.current = { clips, pps, lanes, playhead, media, padL, height, width, ROW, extent, tops, laneH, fit };
  const rowTop = (row: number) => tops[row] ?? RULER;
  /** the lane whose band (with the gap under it) holds this y in timeline pixels, or the nearest one */
  const rowAtY = (y: number): number => {
    const { tops: T, laneH: H } = live.current;
    let best = 0;
    for (let i = 0; i < T.length; i++) if (y >= T[i]!) best = i;
    void H;
    return best;
  };
  /** where a pie sits on a strip: the middle of the part of the strip that is on screen (like the bin of a gap) */
  const pieX = (left: number, w: number): number => {
    const v0 = playhead * pps;
    const lo = Math.max(left, v0);
    const hi = Math.min(left + w, v0 + viewW);
    return w <= 40 || hi <= lo ? w / 2 : Math.max(14, Math.min(w - 14, (lo + hi) / 2 - left));
  };

  // the size of the viewport decides where the yellow line sits
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => (setViewW(el.clientWidth || 360), setViewH(el.clientHeight || 200), setViewL(el.getBoundingClientRect().left));
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, []);
  // the panes change size as soon as a strip is picked up or let go: measure before the screen is drawn, so the yellow line is never drawn in a wrong place
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    setViewW(el.clientWidth || 360);
    setViewL(el.getBoundingClientRect().left);
  }, [carrying, side]);

  useLayoutEffect(() => {
    if (fit && scroller.current && scroller.current.scrollTop) scroller.current.scrollTop = 0;
  }, [fit, viewH]);
  // the layout is frozen a moment after the panes have settled (the bars go away and the timeline grows as soon as a strip is lifted)
  useEffect(() => {
    if (carrying !== 'strip') {
      carryL.current = null;
      setFrozen(false);
      setVOff(0);
      return;
    }
    if (frozenRef.current) return;
    const id = window.setTimeout(() => {
      const el = scroller.current;
      const L = live.current;
      if (!el || !getState().carrying) return;
      carryL.current = { top0: (L.tops[0] ?? RULER) - el.scrollTop, hi0: extRef.current.hi, lo0: extRef.current.lo, n0: L.lanes.length, ROW: L.ROW };
      el.scrollTop = 0;
      setVOff(0);
      setFrozen(true);
    }, 70);
    return () => clearTimeout(id);
  }, [carrying, viewH]);
  // while something is carried the panes change size: follow where the timeline is on screen, so the picked-up lane keeps its place under the finger
  useEffect(() => {
    if (carrying !== 'strip') {
      anchor.current = null;
      return;
    }
    let raf = 0;
    const loop = () => {
      const el = scroller.current;
      if (el) {
        const box = el.getBoundingClientRect();
        const t = box.top;
        setVTop((v) => (Math.abs(v - t) < 0.5 ? v : t));
        const an = anchor.current;
        const L = live.current;
        // more lanes than fit: the lane is kept under the finger by scrolling instead
        const r = an ? L.lanes.indexOf(an.track) : -1;
        if (an && r >= 0 && !L.fit && !frozenRef.current) {
          const want = (L.tops[r] ?? 0) + an.frac * (L.laneH[r] ?? 0) - (an.y - t);
          const max = Math.max(0, el.scrollHeight - el.clientHeight);
          el.scrollTop = Math.max(0, Math.min(max, want));
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [carrying]);

  // the position moved by itself (playing, selecting a clip, zooming): scroll the timeline under the line
  // (not while the person is scrolling by hand: a snapped line is shown without moving the content under their finger)
  const lastUser = useRef(0);
  const settle = useRef(0);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (snapRef.current != null && Math.abs(playhead - snapRef.current) > 1e-6) (snapRef.current = null), setSnapAt(null); // moved by something else
    if (performance.now() - lastUser.current < 220 || getState().carrying === 'tray') return;
    const want = playhead * pps;
    if (Math.abs(el.scrollLeft - want) > 1.5) el.scrollLeft = want;
  }, [playhead, pps, viewW, total]);

  /** moves the yellow line (and optionally the zoom) to a time with a short glide */
  const glideTime = (t1: number, p1: number | null, done?: () => void, half?: () => void) => {
    const p0 = live.current.pps;
    const t0 = getState().playhead;
    const T = 300;
    const start = performance.now();
    let halfDone = false;
    cancelAnimationFrame(glide.current);
    engine.holding = true;
    const tick = () => {
      const k = Math.min(1, (performance.now() - start) / T);
      if (!halfDone && k >= 0.5) (halfDone = true), half?.(); // something that should start while the line is still arriving
      const e = 1 - Math.pow(1 - k, 3);
      lastUser.current = 0;
      if (p1 !== null) setPps(p0 * Math.pow(p1 / p0, e)); // zoom in steps that feel even
      const t = t0 + (t1 - t0) * e;
      set({ playhead: t });
      void engine.showAt(t);
      if (k < 1) glide.current = requestAnimationFrame(tick);
      else {
        engine.holding = false;
        void engine.showAt(t1);
        done?.();
      }
    };
    glide.current = requestAnimationFrame(tick);
  };
  /** picking a strip: the yellow line goes to its first frame, unless it is already somewhere inside the strip (then it stays, so keys can be set without the view jumping) */
  const glide = useRef(0);
  const glideTo = (index: number) => {
    const c = live.current.clips[index];
    if (!c) return;
    const ph = getState().playhead;
    if (ph >= c.at - 1e-6 && ph < clipEnd(c) - 1e-6) return;
    glideTime(c.at, null);
  };

  /** the zoom buttons and the + / - keys: one step in or out, around the yellow line */
  const zoomStep = (dir: number) => {
    const p0 = live.current.pps;
    const p1 = Math.max(MIN_PPS, Math.min(MAX_PPS, p0 * (dir > 0 ? 1.5 : 1 / 1.5)));
    if (Math.abs(p1 - p0) > 1e-6) glideTime(getState().playhead, p1);
  };
  const zoomStepRef = useRef(zoomStep);
  zoomStepRef.current = zoomStep;
  useEffect(() => {
    const z = (e: Event) => zoomStepRef.current((e as CustomEvent<{ dir: number }>).detail.dir);
    window.addEventListener('pc-tl-zoom', z);
    return () => window.removeEventListener('pc-tl-zoom', z);
  }, []);
  // the zoom buttons come after undo and redo when the middle bar has room for them
  const tlRoot = useRef<HTMLDivElement>(null);
  const [zoomRoom, setZoomRoom] = useState(false);
  useEffect(() => {
    const bar = tlRoot.current?.querySelector('.tl-bar') as HTMLElement | null;
    if (!bar) return;
    const check = () => setZoomRoom(bar.closest('.app.side') ? bar.clientHeight >= 490 : bar.clientWidth >= 480);
    const ro = new ResizeObserver(check);
    ro.observe(bar);
    check();
    return () => ro.disconnect();
  }, [exporting, micOn]);

  // the person scrolled: the position follows (one preview refresh per frame at most)
  const seekFrame = useRef(0);
  const pinching = useRef(false);
  const [scrollTop, setScrollTop] = useState(0);
  const snapRef = useRef<number | null>(null);
  const moveTick = useRef(snapTicker());
  const trimTick = useRef(snapTicker());
  const [snapAt, setSnapAt] = useState<number | null>(null);
  const [pulseN, setPulseN] = useState(0); // counts the catches, so the diamond that was caught restarts its pop each time
  // the white outline grows off the diamond when the finger lets go while the line holds on it (n restarts it each time)
  const [ring, setRing] = useState<{ n: number; at: number } | null>(null);
  const ringedAt = useRef<number | null>(null);
  const ringIfSnapped = () => {
    const at = snapRef.current;
    if (at == null || ringedAt.current === at) return;
    ringedAt.current = at;
    setRing((r) => ({ n: (r?.n ?? 0) + 1, at }));
  };
  const touching = useRef(false);
  /** the finger has lifted off a flick and the content is still gliding by itself: the line is not pulled to edges and keys then (it would stop on one of them instead of on the first or last frame) */
  const gliding = useRef(false);
  /** after the hand has let go for a moment, the content slides to where the line is (never while a finger is still down) */
  const armSettle = () => {
    clearTimeout(settle.current);
    if (touching.current) return;
    settle.current = window.setTimeout(() => {
      lastUser.current = 0;
      gliding.current = false;
      const e2 = scroller.current;
      ringIfSnapped();
      if (e2 && !pinching.current && !touching.current && getState().carrying !== 'tray') {
        // (a pile carried over the timeline scrolls it by itself; the line stays where it was, so sliding back to it would throw the view to the start)
        const want = getState().playhead * live.current.pps;
        if (Math.abs(e2.scrollLeft - want) > 1.5) e2.scrollLeft = want;
      }
    }, 160);
  };
  const onScroll = () => {
    const el = scroller.current;
    if (!el || pinching.current) return;
    setScrollTop(el.scrollTop);
    const t = Math.max(0, Math.min(getState().recording ? Infinity : Math.max(totalOf(live.current.clips), live.current.extent), el.scrollLeft / live.current.pps));
    if (Math.abs(t - live.current.playhead) * live.current.pps < 1.5) return;
    if (getState().playing) engine.pause();
    // the line is pulled to the start and end of every strip, like a strip being moved. Once caught it holds until the
    // finger is well past the edge (12 px), so jitter at the border of the magnet cannot flick it in and out
    let at = t;
    const px = live.current.pps;
    const held = snapRef.current;
    const g0 = getState();
    if (gliding.current) {
      if (snapRef.current !== null) (snapRef.current = null), setSnapAt(null);
    } else if (held != null && Math.abs(held - t) * px < 12) at = held;
    else {
      let best = 7 / px;
      let hit: number | null = null;
      for (const c of live.current.clips) {
        for (const e of [c.at, c.at + clipDuration(c)]) if (Math.abs(e - t) < best) (best = Math.abs(e - t)), (hit = e);
      }
      // the keys of the picked strips pull the line too (the keys are drawn on exactly those strips)
      const picked = g0.multi.length > 0 ? live.current.clips.filter((c) => g0.multi.includes(c.id)) : g0.selected >= 0 && live.current.clips[g0.selected] ? [live.current.clips[g0.selected]!] : [];
      for (const sc of picked) {
        for (const kt of allKeyTimes(sc)) {
          const e = tlTime(sc, kt);
          if (e >= sc.at && e <= clipEnd(sc) && Math.abs(e - t) < best) (best = Math.abs(e - t)), (hit = e);
        }
      }
      if (hit != null) {
        at = hit;
        if (hit !== snapRef.current) (setPulseN((n) => n + 1), setRing(null), (ringedAt.current = null));
        try {
          haptic(6);
        } catch {
          /* not supported */
        }
      }
      if (hit == null) ringedAt.current = null;
      snapRef.current = hit;
      setSnapAt(hit);
    }
    // moving around the timeline by hand leaves nothing selected (a strip being dragged or trimmed stays)
    const g = getState();
    if (g.gap && g.multi.length === 0 && !st.current?.active && !trimRef.current && !boxRef.current?.active) deselect(); // a picked gap is let go; a picked strip stays picked
    set({ playhead: at });
    // the content keeps following the finger, the line holds on the strip edge; when the hand lets go, the content slides to the line
    lastUser.current = performance.now();
    armSettle();
    if (!seekFrame.current)
      seekFrame.current = requestAnimationFrame(() => {
        seekFrame.current = 0;
        if (trimRef.current) return;
        // a strip carried past the end makes the timeline longer: the line may follow it there (the engine would pull it back to the old end)
        const keep = engine.openEnd;
        if (getState().carrying) engine.openEnd = true;
        void engine.showAt(getState().playhead);
        engine.openEnd = keep;
      });
  };

  // touch: pinch to zoom, and no scrolling while a strip is picked up
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let pinch: { d0: number; pps0: number } | null = null;
    // one finger: whichever direction wins in the first few pixels owns the whole drag (sideways seeks, up/down zooms)
    let lock: { x: number; y: number; pps0: number; axis: 'x' | 'y' | null } | null = null;
    let trail: { t: number; x: number; left: number }[] = [];
    const dist = (e: TouchEvent) => Math.hypot(e.touches[0]!.clientX - e.touches[1]!.clientX, e.touches[0]!.clientY - e.touches[1]!.clientY);
    const start = (e: TouchEvent) => {
      touching.current = true;
      gliding.current = false;
      (ringedAt.current = null), setRing(null);
      engine.holding = true; // no full-size frame while a finger holds the position
      cancelAnimationFrame(glide.current);
      clearTimeout(settle.current);
      trail = [];
      lock = e.touches.length === 1 && !(e.target as Element).closest('.trim-h, .tl-ruler') ? { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY, pps0: live.current.pps, axis: null } : null;
      if (e.touches.length === 2) {
        lock = null;
        abortDrags();
        pinch = { d0: dist(e), pps0: live.current.pps };
        pinching.current = true;
        if (st.current) {
          clearTimeout(st.current.timer);
          st.current = null;
        }
      }
    };
    const mv = (e: TouchEvent) => {
      if (pinch && e.touches.length === 2) {
        e.preventDefault();
        setPps(Math.max(MIN_PPS, Math.min(MAX_PPS, (pinch.pps0 * dist(e)) / pinch.d0)));
      } else if (st.current?.active || slipRef.current?.active || trimRef.current || boxRef.current?.active) e.preventDefault();
      else if (lock && e.touches.length === 1 && (lock.axis === 'y' || (lock.axis === null && Math.hypot(e.touches[0]!.clientX - lock.x, e.touches[0]!.clientY - lock.y) > 10))) {
        const dx = e.touches[0]!.clientX - lock.x;
        const dy = e.touches[0]!.clientY - lock.y;
        if (lock.axis === null) lock.axis = Math.abs(dy) > Math.abs(dx) * 1.2 && el.scrollHeight <= el.clientHeight + 2 ? 'y' : 'x';
        if (lock.axis === 'y') {
          trail = []; // the sideways trail from before the zoom is about another zoom level
          e.preventDefault();
          // a strip that was only touched (not picked up, not slid) lets go: this drag is a zoom
          if (st.current && !st.current.active) (clearTimeout(st.current.timer), (st.current = null));
          if (slipRef.current && !slipRef.current.active) slipRef.current = null;
          const wasZooming = pinching.current;
          pinching.current = true; // the scroll that follows a zoom is not a seek
          el.style.overflowX = 'hidden'; // sideways is off for the rest of this drag
          // switching the overflow can throw the scroll position back to 0 (WebKit): put it where the line is, right away
          if (!wasZooming) el.scrollLeft = getState().playhead * live.current.pps;
          setPps(Math.max(MIN_PPS, Math.min(MAX_PPS, lock.pps0 * Math.exp(-dy / 140))));
        }
      } else if (e.touches.length === 1) {
        const now = performance.now();
        trail.push({ t: now, x: e.touches[0]!.clientX, left: el.scrollLeft });
        trail = trail.filter((p) => now - p.t < 120);
      }
    };
    const end = (e: TouchEvent) => {
      if (e.touches.length === 0) {
        touching.current = false;
        gliding.current = true;
        ringIfSnapped();
        armSettle();
        engine.letGo();
      }
      if (lock?.axis === 'y') trail = [];
      if (lock?.axis === 'y' && e.touches.length === 0)
        requestAnimationFrame(() => {
          el.style.overflowX = '';
          el.scrollLeft = getState().playhead * live.current.pps; // re-pin: the line must still be on the same moment
          requestAnimationFrame(() => (pinching.current = false));
        });
      if (e.touches.length === 0) lock = null;
      if (e.touches.length < 2) (pinch = null, (pinching.current = false));
      if (e.touches.length === 0 && trail.length) {
        // a slow, careful scroll must stop exactly where the finger stopped (no slide from the lift-off)
        const a = trail[0]!;
        const b = trail[trail.length - 1]!;
        const v = b.t > a.t ? Math.abs(b.x - a.x) / (b.t - a.t) : 0;
        if (v < 0.35 || performance.now() - b.t > 60) {
          const left = b.left;
          el.style.overflowX = 'hidden';
          el.scrollLeft = left;
          requestAnimationFrame(() => (el.style.overflowX = ''));
        }
      }
      trail = [];
    };
    // a mouse has no touch scrolling: drag sideways to seek, up or down to zoom (same rule as a finger)
    let pm: { id: number; x: number; left: number; top: number; y: number; pps0: number; axis: 'x' | 'y' | 'free' | null; onStrip: boolean } | null = null;
    const mDown = (e: PointerEvent) => {
      const onStrip = !!(e.target as Element).closest('.strip-clip');
      if ((e.pointerType !== 'mouse' && e.pointerType !== 'pen') || e.button !== 0 || (e.target as Element).closest('.trim-h, .tl-ruler') || (!onStrip && (e.target as Element).closest('button'))) return;
      touching.current = true;
      gliding.current = false;
      (ringedAt.current = null), setRing(null);
      engine.holding = true;
      clearTimeout(settle.current);
      pm = { id: e.pointerId, x: e.clientX, left: el.scrollLeft, top: el.scrollTop, y: e.clientY, pps0: live.current.pps, axis: null, onStrip };
    };
    const mMove = (e: PointerEvent) => {
      if (!pm || pm.id !== e.pointerId) return;
      if (e.buttons === 0) return void (pm = null);
      if (boxRef.current?.active) return void (pm = null);
      // a strip that is picked up (or a picture being slid) owns the drag: moving it up or down must not zoom the timeline
      if (st.current?.active || slipRef.current?.active) return void (pm = null);
      const dx = e.clientX - pm.x;
      const dy = e.clientY - pm.y;
      if (pm.axis === null) {
        if (Math.hypot(dx, dy) < 8) return;
        // with more layers than fit the drag moves the timeline freely, sideways to seek and up or down to scroll the layers at the same time
        // (like a finger); otherwise it is locked to its first direction: sideways seeks, up or down zooms
        const vert = Math.abs(dy) > Math.abs(dx) * 1.2;
        pm.axis = el.scrollHeight > el.clientHeight + 2 ? 'free' : vert ? 'y' : 'x';
        // on the picture of a strip that is open for editing a sideways drag slides the picture inside it; on any other strip it moves the
        // timeline like a finger does (picking the strip up needs a hold)
        if (pm.onStrip && !vert && slipRef.current) return void (pm = null);
        // the timeline takes the pointer now, the strip under it will not hear another move: its pick-up timer must not fire (a scroll is not a hold)
        if (st.current && !st.current.active) (clearTimeout(st.current.timer), (st.current = null));
        if (vert && slipRef.current && !slipRef.current.active) (clearTimeout(slipTimer.current), slipRef.current.fine && endFine(), (slipRef.current = null));
        if (boxRef.current) (clearTimeout(boxRef.current.timer), (boxRef.current = null));
        swallow.current = true;
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          /* gone */
        }
      }
      if (pm.axis === 'x' || pm.axis === 'free') el.scrollLeft = pm.left - dx;
      if (pm.axis === 'free') el.scrollTop = pm.top - dy;
      else if (pm.axis === 'y') {
        pinching.current = true;
        setPps(Math.max(MIN_PPS, Math.min(MAX_PPS, pm.pps0 * Math.exp(-dy / 140))));
      }
    };
    const mUp = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' || e.pointerType === 'pen') (touching.current = false), ringIfSnapped(), armSettle(), engine.letGo();
      if (!pm || pm.id !== e.pointerId) return;
      const was = pm.axis;
      pm = null;
      if (was) window.setTimeout(() => ((swallow.current = false), (pinching.current = false)), 60);
    };
    // a pen is handled like a mouse (drag to seek or zoom). The browser would otherwise pan the timeline itself and cancel
    // the hold for box select, so while a pen hovers over the timeline the browser's own panning is switched off
    // (a pen has no touchmove events that could be cancelled later, unlike a finger)
    const penNear = (e: PointerEvent) => {
      if (e.pointerType === 'pen') el.style.touchAction = 'none';
    };
    const penAway = (e: PointerEvent) => {
      if (e.pointerType === 'pen' && e.buttons === 0) el.style.touchAction = '';
    };
    const fingerDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch') el.style.touchAction = '';
    };
    el.addEventListener('pointerover', penNear);
    el.addEventListener('pointermove', penNear);
    el.addEventListener('pointerleave', penAway);
    el.addEventListener('pointerdown', fingerDown, true);
    el.addEventListener('pointerdown', mDown);
    el.addEventListener('pointermove', mMove);
    el.addEventListener('pointerup', mUp);
    el.addEventListener('pointercancel', mUp);
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', mv, { passive: false });
    el.addEventListener('touchend', end, { passive: true });
    el.addEventListener('touchcancel', end, { passive: true });
    const noMenu = (e: Event) => e.preventDefault(); // a pen held down would otherwise open a context menu and cancel the hold
    el.addEventListener('contextmenu', noMenu);
    return () => {
      el.removeEventListener('contextmenu', noMenu);
      el.removeEventListener('pointerover', penNear);
      el.removeEventListener('pointermove', penNear);
      el.removeEventListener('pointerleave', penAway);
      el.removeEventListener('pointerdown', fingerDown, true);
      el.removeEventListener('pointerdown', mDown);
      el.removeEventListener('pointermove', mMove);
      el.removeEventListener('pointerup', mUp);
      el.removeEventListener('pointercancel', mUp);
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', mv);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
    };
  }, []);

  // ---------- box select: hold on empty space, then drag a box over the strips ----------

  const [box, setBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const boxRef = useRef<{ id: number; sx: number; sy: number; x0: number; y0: number; x1: number; y1: number; timer: number; active: boolean; cx: number; cy: number; raf: number } | null>(null);
  const toContent = (cx: number, cy: number) => {
    const el = scroller.current!;
    const r = el.getBoundingClientRect();
    return { x: cx - r.left + el.scrollLeft, y: cy - r.top + el.scrollTop };
  };
  /** while the box is being drawn, a finger near an edge scrolls the timeline (like moving a strip) and the box grows with it */
  const boxFrame = () => {
    const b = boxRef.current;
    const el = scroller.current;
    if (!b || !b.active || !el) return;
    const r = el.getBoundingClientRect();
    if (b.cx < r.left + EDGE) el.scrollLeft -= Math.ceil(((r.left + EDGE - b.cx) / EDGE) * 14);
    else if (b.cx > r.right - EDGE) el.scrollLeft += Math.ceil(((b.cx - (r.right - EDGE)) / EDGE) * 14);
    if (b.cy < r.top + RULER + 14) el.scrollTop -= Math.ceil(Math.min(1, (r.top + RULER + 14 - b.cy) / 40) * 5);
    else if (b.cy > r.bottom - 24) el.scrollTop += Math.ceil(Math.min(1, (b.cy - (r.bottom - 24)) / 40) * 5);
    const p = toContent(b.cx, b.cy);
    b.x1 = p.x;
    b.y1 = p.y;
    setBox({ x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 });
    b.raf = requestAnimationFrame(boxFrame);
  };
  const boxDown = (e: PointerEvent) => {
    const el = scroller.current;
    if (live.current.clips.length === 0) return; // nothing to pick in an empty project (the preview does the same)
    if (!el || !isFirst(e) || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if ((e.target as Element).closest('.strip-clip, .trim-h, .gap-trash, .tl-ruler')) return;
    const p = toContent(e.clientX, e.clientY);
    const b = { id: e.pointerId, sx: e.clientX, sy: e.clientY, x0: p.x, y0: p.y, x1: p.x, y1: p.y, timer: 0, active: false, cx: e.clientX, cy: e.clientY, raf: 0 };
    boxRef.current = b;
    ringStart(HOLD_MS);
    b.timer = window.setTimeout(() => {
      if (boxRef.current !== b) return;
      b.active = true;
      engine.pause();
      try {
        haptic(12);
      } catch {
        /* not supported */
      }
      try {
        el.setPointerCapture(b.id);
      } catch {
        /* the pointer is gone */
      }
      setBox({ x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 });
      hold('Box select');
      b.raf = requestAnimationFrame(boxFrame);
    }, HOLD_MS);
  };
  const boxMove = (e: PointerEvent) => {
    const b = boxRef.current;
    if (!b || e.pointerId !== b.id) return;
    if (!b.active) {
      if (Math.hypot(e.clientX - b.sx, e.clientY - b.sy) > WOBBLE) {
        clearTimeout(b.timer); // a scroll, not a box
        boxRef.current = null;
      }
      return;
    }
    b.cx = e.clientX;
    b.cy = e.clientY;
    const p = toContent(e.clientX, e.clientY);
    b.x1 = p.x;
    b.y1 = p.y;
    setBox({ x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 });
  };
  const boxUp = (e: PointerEvent) => {
    const b = boxRef.current;
    if (!b || e.pointerId !== b.id) return;
    clearTimeout(b.timer);
    cancelAnimationFrame(b.raf);
    boxRef.current = null;
    if (!b.active) return;
    releaseHud();
    setBox(null);
    swallow.current = true;
    setTimeout(() => (swallow.current = false), 0);
    if (e.type !== 'pointerup') return;
    const { clips: cs, pps: k, lanes: ln, padL: pl } = live.current;
    const l = Math.min(b.x0, b.x1);
    const r = Math.max(b.x0, b.x1);
    const t = Math.min(b.y0, b.y1);
    const bt = Math.max(b.y0, b.y1);
    const hits = cs.filter((c) => {
      const row = ln.indexOf(c.track);
      if (row < 0) return false;
      const x = pl + c.at * k;
      const w = Math.max(14, clipDuration(c) * k);
      const y = rowTop(row);
      return x < r && x + w > l && y < bt && y + ROW > t;
    });
    if (hits.length === 0) return;
    // a second box adds to what is already picked
    const ids = [...new Set([...(getState().multi.length ? getState().multi : []), ...hits.map((c) => c.id)])];
    // a box that catches a single strip just picks it: multi-selection starts with two
    if (ids.length === 1) {
      const k1 = cs.findIndex((c) => c.id === ids[0]);
      if (k1 >= 0) return selectClip(k1, { keepPlayhead: true });
    }
    setMulti(ids);
  };

  // ---------- moving a strip ----------

  /** nearest snap for a strip starting at `at` that is `dur` long: where it goes, and the edge it lines up with */
  const snap = (index: number, at: number, dur: number): { at: number; guide: number | null } => {
    const { clips: cs, pps: k, playhead: ph } = live.current;
    const limit = SNAP_PX / k;
    const points = [0, ph];
    cs.forEach((c, i) => {
      if (i !== index && !getState().multi.includes(c.id)) points.push(c.at, clipEnd(c));
    });
    let best = at;
    let guide: number | null = null;
    let d = limit;
    for (const p of points) {
      for (const cand of [p, p - dur]) {
        const dd = Math.abs(at - cand);
        if (dd < d) (d = dd), (best = cand), (guide = p);
      }
    }
    // a strip may be dragged to before 0:00 (as far as the left edge of the timeline); letting go evens everything out
    return { at: Math.max(-live.current.padL / k, best), guide };
  };

  /** the strips that are carried together: the picked group, or the one strip */
  const carriedIds = (i = st.current?.i ?? -1): string[] => {
    const g = getState();
    const lead = live.current.clips[i];
    if (lead && g.multi.includes(lead.id)) return live.current.clips.filter((c) => g.multi.includes(c.id)).map((c) => c.id);
    return lead ? [lead.id] : [];
  };
  /** where the finger is while strips are carried up over the preview (they fly there as a card, outside the timeline) */
  const [fly, setFly] = useState<{ x: number; y: number } | null>(null);
  /** the place in the middle bar the carried strip is over (replace, delete, duplicate, reset) */
  const [dropOpt, setDropOpt] = useState<string | null>(null);
  /**
   * The strips carried over the middle bar (outside the lanes): they follow the finger as free cards. Over Replace, Reset or Duplicate they glide back to where
   * they were picked up (Duplicate also shows its copies on the lane they would land on), over Delete they shrink away. Moving off again hands them back to the finger.
   * Written by frame() on every tick, which also redraws, so a plain ref is enough.
   */
  const cards = useRef<{ mode: 'follow' | 'home' | 'vanish'; list: CarryCard[]; copies: CarryCard[]; glide: boolean } | null>(null);
  const glideUntil = useRef(0);
  const frame = () => {
    const s = st.current;
    const el = scroller.current;
    if (!s || !s.active || !el) return;
    // everything that changes while lanes are added (lane count, strip height) is read fresh: this function keeps running from an old render
    const { clips: cs, pps: k, lanes: ln, height: h, ROW } = live.current;
    const clip = cs[s.i];
    if (!clip) return;
    const r = el.getBoundingClientRect();
    // a finger over the preview (above the timeline) scrolls nothing
    const above = s.y < r.top || (!!document.querySelector('.app.side') && s.x < r.left);
    let vx = 0;
    if (above) vx = 0;
    else if (s.x < r.left + EDGE) vx = -Math.ceil(((r.left + EDGE - s.x) / EDGE) * 14);
    else if (s.x > r.right - EDGE) vx = Math.ceil(((s.x - (r.right - EDGE)) / EDGE) * 14);
    if (vx) el.scrollLeft += vx;
    // the layers scroll when the carried strip touches the edge of the lanes (not when the finger does): the strip hangs from the finger at the place it was grabbed
    const stripTop = s.y - (s.grab ?? 0.5) * ROW;
    const stripBottom = stripTop + ROW;
    let vy = 0;
    if (above) vy = 0;
    else if (stripTop < r.top + RULER + 4) vy = -Math.ceil(Math.min(1, (r.top + RULER + 4 - stripTop) / 30) * 5);
    else if (stripBottom > r.bottom - 4) vy = Math.ceil(Math.min(1, (stripBottom - (r.bottom - 4)) / 30) * 5);
    if (vy) {
      if (frozenRef.current) setVOff((v) => v - vy);
      else el.scrollTop += vy;
    }
    const raw = s.at0 + (s.x - s.x0 + (el.scrollLeft - s.scroll0)) / k;
    const sn = snap(s.i, raw, clipDuration(clip));
    let at = sn.at;
    // a picked group moves as one: the front-most member stops at 0 and so does everyone else, while the finger keeps moving
    const ms = getState().multi;
    if (ms.includes(clip.id)) {
      const first = cs.reduce((m, c) => (ms.includes(c.id) ? Math.min(m, c.at) : m), Infinity);
      if (Number.isFinite(first)) at = Math.max(at, clip.at - first - live.current.padL / k);
    }
    // the strip follows the finger; held on the free lane at the top or bottom edge, more lanes open one by one
    const fingerY = s.y - r.top + el.scrollTop;
    const top = Math.max(RULER, Math.min(h - ROW - 4, fingerY - (s.grab ?? 0.5) * ROW));
    let row = 0;
    {
      const T = live.current.tops;
      for (let i = 0; i < T.length; i++) if (top + ROW / 2 >= T[i]!) row = i;
    }
    row = Math.max(0, Math.min(ln.length - 1, row));
    const track = ln[row]!;
    const zone = above ? null : row === 0 ? 'top' : row === ln.length - 1 ? 'bottom' : null;
    const now = performance.now();
    if (zone !== s.edge) (s.edge = zone), (s.edgeAt = now);
    else if (zone && !frozenRef.current && now - (s.edgeAt ?? now) > 420) {
      s.edgeAt = now;
      setExt((x) => (zone === 'top' ? { ...x, hi: x.hi + 1 } : { ...x, lo: x.lo + 1 }));
      // a new lane at the bottom comes into view by scrolling down to it
      if (zone === 'bottom') requestAnimationFrame(() => requestAnimationFrame(() => (el.scrollTop = el.scrollHeight)));
    }
    {
      const hit = (document.elementFromPoint(s.x, s.y) as Element | null)?.closest?.('[data-drop]') as HTMLElement | null;
      const key = hit && !hit.classList.contains('off') ? (hit.dataset.drop ?? null) : null;
      if (key !== (s.opt ?? null)) {
        s.opt = key;
        setDropOpt(key);
        if (key) {
          try {
            haptic(8);
          } catch {
            /* not supported */
          }
        }
      }
    }
    moveTick.current(sn.guide);
    // carried up over the preview: it would go to the yellow line on a layer of its own (the same outline as a card from the Import tab)
    const onStage = !s.opt && (side || s.y < r.top - 4) && !!whereAt(s.x, s.y).stage;
    // over the middle bar (or anywhere else outside the lanes and the preview): the strips are free cards that follow the finger
    const floating = above && !onStage;
    if (floating) {
      const key = s.opt ?? null;
      const mode = key === 'delete' ? 'vanish' : key === 'reset' || key === 'replace' || key === 'duplicate' ? 'home' : 'follow';
      const T = live.current.tops;
      const group = carriedIds().map((id) => cs.find((c) => c.id === id)).filter((c): c is Clip => !!c);
      const rowY = (track: number): number => {
        const row = ln.indexOf(track);
        if (row >= 0) return r.top - el.scrollTop + (T[row] ?? RULER);
        // a lane that does not exist yet: where it would be, in line with the others
        const step = ROW + GAP;
        return row < 0 && track > ln[0]! ? r.top - el.scrollTop + (T[0] ?? RULER) - (track - ln[0]!) * step : r.top - el.scrollTop + (T[T.length - 1] ?? RULER) + (ln[ln.length - 1]! - track) * step;
      };
      const homeOf = (c: Clip, track = c.track): CarryCard => {
        const w0 = clipDuration(c) * k;
        const x0 = r.left + live.current.padL + c.at * k - el.scrollLeft;
        const x1 = Math.max(x0, r.left);
        const x2 = Math.min(x0 + w0, r.right);
        const w = Math.max(28, x2 - x1);
        return { id: c.id, mediaId: c.mediaId, x: Math.min(x1, r.right - w), y: Math.max(r.top + RULER - ROW + 8, Math.min(r.bottom - 8, rowY(track))), w, h: ROW, lead: c.id === clip.id };
      };
      const lead = group.find((c) => c.id === clip.id) ?? clip;
      // while it follows the finger over the bar the card is smaller than the lane, so the buttons under it stay readable
      const wf = Math.max(56, Math.min(110, clipDuration(lead) * k));
      const hf = Math.min(ROW, 38);
      const here = { x: s.x - wf / 2, y: s.y - (s.grab ?? 0.5) * hf };
      const list = (group.length ? group : [clip]).map((c) => (mode === 'home' ? homeOf(c) : { id: c.id, mediaId: c.mediaId, ...here, w: wf, h: hf, lead: c.id === clip.id }));
      const d = key === 'duplicate' ? duplicateShift(group.length ? group : [clip]) : 0;
      const copies = key === 'duplicate' ? (group.length ? group : [clip]).map((c) => homeOf(c, c.track + d)) : [];
      if ((cards.current?.mode ?? 'follow') !== mode) glideUntil.current = now + 260;
      cards.current = { mode, list, copies, glide: now < glideUntil.current };
    } else cards.current = null;
    setMove({ index: s.i, at, track, top, guide: sn.guide });
    if (onStage !== !!s.stage) {
      s.stage = onStage;
      if (!onStage) showDropPreview(null);
      setFly(onStage ? { x: s.x, y: s.y } : null);
    } else if (onStage) setFly({ x: s.x, y: s.y });
    {
      // the name of what the strip is over follows the finger
      const label = onStage ? 'Stack at the yellow line' : '';
      if ((label || '') !== (s.toast ?? '')) {
        s.toast = label;
        if (label) hold(label);
        else if (s.opt) dismissHud();
        else releaseHud();
      }
    }
    if (onStage && now - (s.pvAt ?? 0) > 90) {
      s.pvAt = now;
      const group = carriedIds().map((id) => live.current.clips.find((c) => c.id === id)).filter((c): c is Clip => !!c);
      showDropPreview({ x: s.x, y: s.y, fx: s.x, kinds: group.map((c) => live.current.media[c.mediaId]?.kind === 'audio'), durs: group.map((c) => clipDuration(c)), mode: 'stage', quiet: true });
    }
    s.raf = requestAnimationFrame(frame);
  };

  const finish = (commit: boolean) => {
    const s = st.current;
    if (!s) return;
    clearTimeout(s.timer);
    cancelAnimationFrame(s.raf);
    st.current = null;
    setExt({ hi: 0, lo: 0 });
    if (s.active) {
      swallow.current = true;
      setTimeout(() => (swallow.current = false), 400); // a hold that lifts without moving still gets a click: that is not a tap
      const onStage = !!s.stage;
      const opt = commit ? (s.opt ?? null) : null;
      set({ carrying: false });
      setFly(null);
      setDropOpt(null);
      cards.current = null;
      releaseHud();
      if (onStage) {
        showDropPreview(null);
        if (commit) {
          // let go over the preview: every carried strip goes to the yellow line, each on a layer of its own (sounds below, pictures above)
          const ids = carriedIds(s.i);
          const at = Math.round(live.current.playhead * 100) / 100;
          stackClips(ids, at);
        }
      }
      setMove((d) => {
        if (commit && d && !onStage && !opt) {
          const c = live.current.clips[d.index];
          if (c && (d.at !== c.at || d.track !== c.track)) (getState().multi.includes(c.id) ? moveMulti : moveClipTo)(d.index, d.at, d.track);
        }
        return null;
      });
      // let go over one of the four places in the middle bar: the strip stays where it was and that is done to it
      if (opt) {
        engine.pause();
        if (opt === 'delete') deleteClip(s.i);
        else if (opt === 'duplicate') duplicateClip(s.i);
        else if (opt === 'reset') resetClips(carriedIds(s.i).map((id) => live.current.clips.findIndex((c) => c.id === id)).filter((x) => x >= 0));
        else if (opt === 'replace') set({ drawer: 'replace', tool: 'replace', handles: true });
      }
    }
  };

  const down = (i: number, forced?: { target: HTMLElement }) => (e: PointerEvent) => {
    if (!forced) {
      const g = getState();
      const c0 = clips[i];
      if (g.handles && g.selected === i && g.multi.length === 0 && c0 && slippable(g.project.media[c0.mediaId]) && !(e.target as Element).closest('.trim-h')) {
        slipRef.current = { id: e.pointerId, i, x0: e.clientX, y0: e.clientY, base: { start: c0.start, end: c0.end }, active: false, cur: { start: c0.start, end: c0.end }, lx: e.clientX, fine: false, ax: e.clientX };
        // holding the finger still on the picture starts fine control of the offset (10x slower); moving a strip needs select mode (a tap on it)
        clearTimeout(slipTimer.current);
        ringStart(HOLD_MS);
        slipTimer.current = window.setTimeout(() => {
          const sp = slipRef.current;
          if (!sp || sp.active || sp.fine || sp.id !== e.pointerId) return;
          sp.fine = true;
          sp.ax = sp.lx;
          startFine();
          fineValue(`Offset ${fmtTime(sp.base.start, 2)}`);
          haptic(14);
        }, HOLD_MS);
        return;
      }
    }
    if (st.current) finish(false);
    const el = scroller.current;
    const clip = clips[i];
    if (!el || !clip) return;
    const target = forced?.target ?? (e.currentTarget as HTMLElement);
    const s: NonNullable<typeof st.current> = { id: e.pointerId, i, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, at0: clip.at, track0: clip.track, scroll0: el.scrollLeft, scrollTop0: el.scrollTop, timer: 0, active: false, raf: 0, opt: null };
    st.current = s;
    if (!forced) ringStart(HOLD_MS);
    s.timer = window.setTimeout(() => {
      s.active = true;
      s.scroll0 = el.scrollLeft;
      s.scrollTop0 = el.scrollTop;
      s.x0 = s.x;
      s.y0 = s.y;
      engine.pause();
      if (!getState().multi.includes(clip.id)) selectClip(i, { keepPlayhead: true });
      {
        const r0 = live.current.lanes.indexOf(clip.track);
        const box = el.getBoundingClientRect();
        const lt = box.top - el.scrollTop + (live.current.tops[r0] ?? RULER);
        anchor.current = r0 < 0 ? null : { track: clip.track, y: s.y, frac: Math.max(0, Math.min(1, (s.y - lt) / Math.max(1, live.current.laneH[r0] ?? ROW))) };
        setVTop(box.top);
      }
      set({ carrying: 'strip' }); // the bars go away, the timeline grows (the same as carrying a pile from the Add tab)
      try {
        target.setPointerCapture(s.id);
      } catch {
        /* the pointer is gone */
      }
      try {
        haptic(12);
      } catch {
        /* not supported */
      }
      // the strip's own element may be redrawn while it is carried (lanes opening, the bars changing): the end of the touch and its moves are also
      // listened for on the window, so a carried strip can never be left hanging
      const winMove = (ev: PointerEvent) => {
        if (ev.pointerId !== s.id || !st.current || st.current !== s) return;
        s.x = ev.clientX;
        s.y = ev.clientY;
      };
      const cleanup = () => {
        window.removeEventListener('pointermove', winMove, true);
        window.removeEventListener('pointerup', winUp, true);
        window.removeEventListener('pointercancel', winUp, true);
        window.removeEventListener('pointerdown', winDown, true);
        window.removeEventListener('touchend', winEnd, true);
        window.removeEventListener('touchcancel', winEnd, true);
      };
      const winUp = (ev: PointerEvent) => {
        if (ev.pointerId !== s.id) return;
        cleanup();
        if (st.current === s) finish(ev.type === 'pointerup');
      };
      // a second finger drops the strips where they are (nothing can be left hanging under a finger that is not the carrying one)
      const winDown = (ev: PointerEvent) => {
        if (ev.pointerId === s.id) return;
        ev.preventDefault();
        ev.stopPropagation();
        cleanup();
        if (st.current === s) finish(true);
      };
      // some browsers lose the lift-off of the carrying finger when another one is down: no finger left means it is over
      const winEnd = (ev: TouchEvent) => {
        if (ev.touches.length > 0) return;
        cleanup();
        if (st.current === s) finish(true);
      };
      window.addEventListener('pointerdown', winDown, true);
      window.addEventListener('touchend', winEnd, true);
      window.addEventListener('touchcancel', winEnd, true);
      window.addEventListener('pointermove', winMove, true);
      window.addEventListener('pointerup', winUp, true);
      window.addEventListener('pointercancel', winUp, true);
      const row = live.current.lanes.indexOf(clip.track);
      s.grab = (s.y0 - el.getBoundingClientRect().top + el.scrollTop - rowTop(row)) / ROW;
      setMove({ index: i, at: clip.at, track: clip.track, top: rowTop(row), guide: null });
      s.raf = requestAnimationFrame(frame);
    }, forced ? 0 : HOLD_MS);
  };
  const onMove = (e: PointerEvent) => {
    const sp = slipRef.current;
    if (sp && e.pointerId === sp.id) {
      sp.lx = e.clientX;
      const dx = sp.fine ? (e.clientX - sp.ax) * 0.1 : e.clientX - sp.x0;
      if (!sp.active) {
        if (sp.fine ? Math.abs(e.clientX - sp.ax) <= 2 : Math.abs(dx) <= WOBBLE) return;
        sp.active = true;
        engine.pause();
        // sliding the picture inside the strip changes both of its ends: the first and the last frame are shown side by side, like while an edge is trimmed
        engine.setSplitLabels(`Start ${fmtTime(sp.base.start, 2)}`, `End ${fmtTime(sp.base.end, 2)}`);
        try {
          (e.currentTarget as HTMLElement).setPointerCapture(sp.id);
        } catch {
          /* the pointer is gone */
        }
      }
      const clip = live.current.clips[sp.i];
      const m = live.current.media[clip?.mediaId ?? ''];
      if (!clip) return;
      const len = sp.base.end - sp.base.start;
      const dur = m?.duration ?? clip.end;
      // the picture follows the finger: dragging right shows earlier parts of the file
      const start = Math.max(0, Math.min(Math.max(0, dur - len), sp.base.start - (dx / live.current.pps) * clip.speed));
      sp.cur = { start, end: start + len };
      setTrim({ index: sp.i, at: clip.at, start, end: start + len });
      setSlip(sp.i);
      if (sp.fine) fineValue(`Offset ${fmtTime(start, 2)}`);
      else hold(`Offset ${fmtTime(start, 2)}`);
      engine.setSplitLabels(`Start ${fmtTime(start, 2)}`, `End ${fmtTime(start + len, 2)}`);
      // both halves follow the finger (only a video has frames to show)
      if (isVid(m)) engine.slipTo(sp.i, start, Math.max(start, start + len - 0.05));
      else engine.scrubSource(sp.i, start, false);
      return;
    }
    const s = st.current;
    if (!s || e.pointerId !== s.id) return;
    s.x = e.clientX;
    s.y = e.clientY;
    if (!s.active && Math.hypot(e.clientX - s.x0, e.clientY - s.y0) > WOBBLE) {
      clearTimeout(s.timer); // a scroll, not a pick-up
      st.current = null;
    }
  };
  const up = (e: PointerEvent) => {
    const sp = slipRef.current;
    if (sp && e.pointerId === sp.id) {
      slipRef.current = null;
      clearTimeout(slipTimer.current);
      if (sp.fine) endFine();
      if (sp.active) {
        engine.endSplit();
        swallow.current = true;
        setTimeout(() => (swallow.current = false), 0);
        setTrim(null);
        setSlip(null);
        releaseHud();
        if (e.type === 'pointerup' && (sp.cur.start !== sp.base.start || sp.cur.end !== sp.base.end)) updateClip(sp.i, { start: sp.cur.start, end: sp.cur.end });
        void engine.showAt(getState().playhead);
      }
      return;
    }
    const s = st.current;
    if (s && e.pointerId === s.id) finish(e.type === 'pointerup');
  };

  // ---------- trimming with the handles of the selected strip ----------

  const trimRef = useRef<{ id: number; i: number; side: 'left' | 'right'; x0: number; x: number; scroll0: number; raf: number; base: { at: number; start: number; end: number }; cur: Trim; guide?: number | null; seen?: boolean; moved?: boolean } | null>(null);
  const [trimGuide, setTrimGuide] = useState<number | null>(null);

  const solveTrim = (t: NonNullable<typeof trimRef.current>, dx: number): Trim => {
    const clip = live.current.clips[t.i]!;
    const m = live.current.media[clip.mediaId];
    const dur = m?.duration ?? clip.end;
    const k = live.current.pps;
    let dt = dx / k; // timeline seconds
    const b = t.base;
    // the edge being dragged sticks to the playhead, the start, and the edges of other strips
    const edge0 = t.side === 'left' ? b.at : b.at + (b.end - b.start) / clip.speed;
    const lim = SNAP_PX / k;
    let best = lim;
    let hitAt: number | null = null;
    const pts = [0, live.current.playhead];
    live.current.clips.forEach((c, i) => {
      if (i !== t.i) pts.push(c.at, clipEnd(c));
    });
    for (const p of pts) {
      const dd = Math.abs(edge0 + dt - p);
      if (dd < best) (best = dd), (hitAt = p);
    }
    if (hitAt != null) dt = hitAt - edge0;
    t.guide = hitAt;
    if (t.side === 'left') {
      // a picture, a color or a text has no time before its start: pulling the left edge out simply makes it longer (it always starts at 0)
      if (m?.kind === 'image') {
        dt = Math.max(dt, -b.at, -(dur - (b.end - b.start)) / clip.speed);
        dt = Math.min(dt, (b.end - b.start - MIN_CLIP) / clip.speed);
        return { index: t.i, at: b.at + dt, start: 0, end: b.end - b.start - dt * clip.speed };
      }
      dt = Math.max(dt, -b.at, -b.start / clip.speed);
      dt = Math.min(dt, (b.end - MIN_CLIP - b.start) / clip.speed);
      return { index: t.i, at: b.at + dt, start: b.start + dt * clip.speed, end: b.end };
    }
    dt = Math.max(dt, (b.start + MIN_CLIP - b.end) / clip.speed);
    dt = Math.min(dt, (dur - b.end) / clip.speed);
    return { index: t.i, at: b.at, start: b.start, end: b.end + dt * clip.speed };
  };
  /** a second finger came down while an edge (or the picture inside a strip) was being dragged: that is a pinch, so the drag is dropped unchanged */
  const abortDrags = () => {
    const t = trimRef.current;
    if (t) {
      cancelAnimationFrame(t.raf);
      trimRef.current = null;
      engine.endSplit();
      releaseHud();
      setTrim(null);
      setTrimGuide(null);
      void engine.showAt(getState().playhead);
    }
    const sp = slipRef.current;
    if (sp) {
      slipRef.current = null;
      if (sp.fine) endFine();
      if (sp.active) {
        engine.endSplit();
        setTrim(null);
        setSlip(null);
        releaseHud();
        void engine.showAt(getState().playhead);
      }
    }
  };
  const trimDown = (i: number, side: 'left' | 'right') => (e: PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const clip = clips[i];
    if (!clip) return;
    engine.pause();
    const last = Math.max(clip.start, clip.end - 0.05);
    // the two halves (first and last frame) only make sense for a video: a picture, a text or a colour looks the same everywhere in it
    if (isVid(media[clip.mediaId])) {
      engine.setSplitLabels(`Start ${fmtTime(clip.start, 2)}`, `End ${fmtTime(clip.end, 2)}`);
      void engine.beginSplit(i, side, side === 'left' ? last : clip.start, side === 'left' ? clip.start : last);
    }
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* the pointer is gone */
    }
    const t = { id: e.pointerId, i, side, x0: e.clientX, x: e.clientX, scroll0: scroller.current?.scrollLeft ?? 0, raf: 0, base: { at: clip.at, start: clip.start, end: clip.end }, cur: { index: i, at: clip.at, start: clip.start, end: clip.end } };
    trimRef.current = t;
    setTrim(t.cur);
    t.raf = requestAnimationFrame(trimFrame);
  };
  /** a finger at the edge of the timeline while an edge is dragged scrolls it (the edge keeps following the finger) */
  const trimFrame = () => {
    const t = trimRef.current;
    const el = scroller.current;
    if (!t || !el) return;
    const r = el.getBoundingClientRect();
    let vx = 0;
    if (t.x < r.left + EDGE) vx = -Math.ceil(((r.left + EDGE - t.x) / EDGE) * 14);
    else if (t.x > r.right - EDGE) vx = Math.ceil(((t.x - (r.right - EDGE)) / EDGE) * 14);
    if (vx) {
      el.scrollLeft += vx;
      applyTrim(t);
    }
    t.raf = requestAnimationFrame(trimFrame);
  };
  const applyTrim = (t: NonNullable<typeof trimRef.current>) => {
    // once the finger has dragged (or the timeline scrolled under it) this is never a tap, even if it ends where it began
    if (Math.abs(t.x - t.x0) >= 6 || Math.abs((scroller.current?.scrollLeft ?? 0) - t.scroll0) >= 6) t.moved = true;
    const prev = t.cur;
    t.cur = solveTrim(t, t.x - t.x0 + ((scroller.current?.scrollLeft ?? 0) - t.scroll0));
    // the edge is at its lowest or highest possible place and the finger keeps pushing: nothing changes, so the picture is not looked up again
    if (t.seen && prev.at === t.cur.at && prev.start === t.cur.start && prev.end === t.cur.end) return;
    t.seen = true;
    setTrim(t.cur);
    hold(`Trim ${fmtTime((t.cur.end - t.cur.start) / (live.current.clips[t.i]?.speed ?? 1), 2)}`);
    trimTick.current(t.guide ?? null);
    setTrimGuide(t.guide ?? null);
    if (isVid(live.current.media[live.current.clips[t.i]?.mediaId ?? ''])) {
      engine.setSplitLabels(`Start ${fmtTime(t.cur.start, 2)}`, `End ${fmtTime(t.cur.end, 2)}`);
      engine.scrubSource(t.i, t.side === 'left' ? t.cur.start : Math.max(t.cur.start, t.cur.end - 0.05), false);
    }
  };
  const trimMove = (e: PointerEvent) => {
    const t = trimRef.current;
    if (!t || e.pointerId !== t.id) return;
    t.x = e.clientX;
    applyTrim(t);
  };
  const trimUp = (e: PointerEvent) => {
    const t = trimRef.current;
    if (!t || e.pointerId !== t.id) return;
    e.stopPropagation(); // the strip under the handle must not read this lift-off as its own tap (that would switch the mode back)
    cancelAnimationFrame(t.raf);
    engine.endSplit();
    trimRef.current = null;
    releaseHud();
    setTrim(null);
    setTrimGuide(null);
    const c = t.cur;
    // a tap on a handle (no drag) puts the handles away, which is how a very short strip gets them back off
    if (e.type === 'pointerup' && !t.moved) set({ handles: false });
    else if (e.type === 'pointerup' && (c.at !== t.base.at || c.start !== t.base.start || c.end !== t.base.end)) updateClip(t.i, { at: t.guide != null ? c.at : Math.round(c.at * 100) / 100, start: c.start, end: c.end });
    void engine.showAt(getState().playhead);
  };

  // tapping empty space between two strips picks that gap (red box with a trash can)
  const laneTap = (e: MouseEvent, track: number) => {
    if (swallow.current || e.target !== e.currentTarget) return;
    if (getState().gap?.lane) return; // the picked lane handles its own tap
    const el = scroller.current;
    if (!el) return;
    const x = e.clientX - el.getBoundingClientRect().left + el.scrollLeft;
    const t = (x - padL) / pps;
    // the dark space before the start and after the end of the project is outside every gap and lane box: a tap there picks nothing
    if (t < 0 || t > totalOf(live.current.clips)) return void deselect();
    const g = gapAt(clips, track, t);
    if (!g && getState().multi.length === 0 && laneRemovable(live.current.clips, track)) {
      // an empty lane between used ones: pick the whole lane (tap it again to take it out)
      engine.pause();
      set({ gap: { track, from: 0, to: Math.max(1, totalOf(live.current.clips)), lane: true }, drawer: null, selected: -1, handles: false, boxMode: false });
      return;
    }
    if (!g || getState().multi.length > 0) {
      deselect(); // empty lane space (or any gap while several strips are picked): nothing is selected any more
      return;
    }
    engine.pause();
    set({ gap: g, drawer: null, selected: -1, handles: false, boxMode: false });
  };
  // ---------- the middle bar and the ruler are the handle that trades height between preview and timeline ----------
  // (no separate divider: any finger that starts on the bar or on the ruler and then travels a few pixels up or down moves the divider;
  // one that only taps still presses the button under it)
  const barDrag = useRef<{ side: boolean; x0: number; id: number; y0: number; h0: number; lo: number; hi: number; thr: number; armed: boolean; drag: boolean; cur: number; el: HTMLElement } | null>(null);
  const barSwallow = useRef(false);
  const [sizing, setSizing] = useState(false);
  const setTlH = (h: number) => window.dispatchEvent(new CustomEvent('pc-tl-height', { detail: h }));
  const saveTlH = () => {
    try {
      localStorage.setItem('pocket-cut-nla:tl-height', String(Math.round(parseFloat(getComputedStyle(document.querySelector('.app')!).getPropertyValue('--tl-h')) || 200)));
    } catch {
      /* ignore */
    }
  };
  const openFocus = () => {
    set({ focus: true, drawer: null, sheet: 'none' });
  };
  const barDown = (e: PointerEvent) => {
    if (!isFirst(e) || (e.pointerType === 'mouse' && e.button !== 0)) return;
    // a new press means the one before it is over (its release can get lost: the window was moved, the mouse was let go outside the page): never stay stuck on it
    const stale = barDrag.current;
    if (stale) {
      barDrag.current = null;
      if (stale.drag) (setSizing(false), engine.letGo());
    }
    const app = document.querySelector('.app') as HTMLElement | null;
    const stage = document.querySelector('.stage') as HTMLElement | null;
    if (!app || !stage) return;
    // beside the preview a sideways drag on the ruler is the timeline's own scroll: only the bar moves the divider
    if (app.classList.contains('side') && (e.currentTarget as HTMLElement).classList.contains('tl-ruler')) return;
    const h0 = parseFloat(getComputedStyle(app).getPropertyValue('--tl-h')) || 200;
    const cs = getComputedStyle(stage);
    const px = (v: string) => parseFloat(v) || 0;
    // the timeline can shrink to nothing and grow until the preview is gone
    // ... but the preview never gets smaller than a fifth of the height the two share (1:4)
    const hi = Math.max(0, Math.round(((h0 + stage.clientHeight - px(cs.paddingTop) - px(cs.paddingBottom)) * 4) / 5));
    // less than one lane (under the ruler) still showing: letting go opens the full preview
    if (app.classList.contains('side')) {
      // preview beside the timeline: the bar (or the ruler) moves the line between them sideways
      const w0 = parseFloat(getComputedStyle(app).getPropertyValue('--pv-w')) || 160;
      const top = window.innerWidth - SIDE_BAR - SIDE_TABS - 90;
      barDrag.current = { side: true, x0: e.clientX, id: e.pointerId, y0: e.clientY, h0: w0, lo: 64, hi: top, thr: top + 28, armed: false, drag: false, cur: w0, el: e.currentTarget as HTMLElement };
      return;
    }
    barDrag.current = { side: false, x0: 0, id: e.pointerId, y0: e.clientY, h0, lo: 0, hi, thr: RULER + ROW, armed: false, drag: false, cur: h0, el: e.currentTarget as HTMLElement };
  };
  const barMove = (e: PointerEvent) => {
    const d = barDrag.current;
    if (!d || d.id !== e.pointerId) return;
    if (!d.drag) {
      if (Math.abs(d.side ? e.clientX - d.x0 : e.clientY - d.y0) < 9) return; // a tap that wobbles a little is still a tap
      d.drag = true;
      d.x0 = e.clientX;
      setSizing(true);
      d.y0 = e.clientY; // the divider starts moving from where the drag began, without a jump
      engine.holding = true; // the picture is drawn small while the divider moves
      try {
        d.el.setPointerCapture(d.id);
      } catch {
        /* the pointer is gone */
      }
    }
    if (d.side) {
      const wide = d.h0 + (e.clientX - d.x0);
      d.armed = wide > d.thr;
      d.cur = Math.round(Math.max(d.lo, Math.min(d.hi, wide)));
      window.dispatchEvent(new CustomEvent('pc-pv-width', { detail: d.cur }));
      return;
    }
    const raw = d.h0 + (d.y0 - e.clientY);
    d.armed = raw < d.thr;
    d.cur = Math.round(Math.max(d.lo, Math.min(d.hi, raw)));
    setTlH(d.cur);
  };
  const barUp = (e: PointerEvent) => {
    const d = barDrag.current;
    if (!d || d.id !== e.pointerId) return;
    barDrag.current = null;
    if (!d.drag) return;
    window.setTimeout(() => setSizing(false), 60);
    engine.letGo();
    barSwallow.current = true;
    window.setTimeout(() => (barSwallow.current = false), 80);
    if (d.armed && e.type === 'pointerup') return openFocus();
    if (d.side) {
      try {
        localStorage.setItem('pocket-cut-nla:pv-width', String(d.cur));
      } catch {
        /* ignore */
      }
      return;
    }
    saveTlH();
  };
  // the release of a press on the divider can be missed by the divider itself (let go outside the window, the window moved, another app took the focus): end it from the window
  useEffect(() => {
    const end = (e: Event) => {
      const d = barDrag.current;
      if (!d) return;
      barUp(e instanceof PointerEvent ? e : ({ pointerId: d.id, type: 'pointercancel' } as PointerEvent));
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('blur', end);
    return () => {
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('blur', end);
    };
  }, []);
  // a pen is not a finger: the browser decides about panning when the pen touches down, so (as on the timeline itself) panning is switched off while a pen hovers
  const penNearBar = (e: PointerEvent) => {
    if (e.pointerType === 'pen') (e.currentTarget as HTMLElement).style.touchAction = 'none';
  };
  const barProps = {
    onPointerDown: barDown,
    onPointerMove: (e: PointerEvent) => (penNearBar(e), barMove(e)),
    onPointerOver: penNearBar,
    onPointerEnter: penNearBar,
    onPointerUp: barUp,
    onPointerCancel: barUp,
    // a long press with a pen opens a context menu on Windows, which would also end the drag
    onContextMenu: (e: Event) => e.preventDefault(),
  };
  /** Play deselects everything first; the layout settles for a couple of frames (the timeline would read that as a hand scroll and stop) and then it plays */
  /** the mic: a tap starts recording at once (the timeline plays, silent), another tap stops */
  const stopMic = () => {
    set({ micOn: false });
    endTake();
    engine.pause();
    say('Mic off');
  };
  const startMic = () => {
    set({ micOn: true });
    say('Recording');
    void playTake();
  };
  const startStop = () => {
    if (getState().playing) return say('Pause'), engine.pause();
    const g = getState();
    const needs = g.selected >= 0 || g.multi.length > 0 || !!g.gap || !!g.drawer;
    say('Play');
    const go = () => void (getState().micOn ? playTake() : engine.play());
    if (!needs) return go();
    deselect();
    requestAnimationFrame(() => requestAnimationFrame(go));
  };
  const gapRow = gap ? lanes.indexOf(gap.track) : -1;
  // edit mode of one strip: the middle bar offers jumps to its ends and the keyframe button
  const barEdit = handles && hasSel && multi.length === 0 && !micOn && !gap;
  const keyOk = useStore(keyHere);
  // the strips the keyframe tools work on: the picked one, or all the picked ones as if they were a single strip
  const pickedClips = multi.length > 0 ? clips.filter((c) => multi.includes(c.id)) : selClip && hasSel ? [selClip] : [];
  const xfOn = (() => {
    const under = pickedClips.filter((c) => playhead >= c.at - 1e-6 && playhead <= clipEnd(c) + 1e-6 && hasTransform(getState(), c));
    return under.length > 0 && under.every((c) => hasKeyAt(c.keys?.xf, srcTime(c, playhead), sameKey(c, fps)));
  })();

  const mode: 'none' | 'select' | 'edit' = micOn || !hasSel ? 'none' : barEdit ? 'edit' : 'select';
  // the places the arrows of the bar jump to. Nothing picked: the first frame of every strip. Something picked: the first frame, every key, the last frame
  // of the picked strip (of all picked strips together when there are several); past either end the arrows go on to the previous / next strip
  const fpsN = Math.max(1, fps);
  const kEps = 0.5 / fpsN;
  const stripT = [...new Set(clips.map((c) => Math.round(c.at * 1000) / 1000))].sort((x, y) => x - y);
  const kt: number[] = (() => {
    if (pickedClips.length === 0) return stripT;
    const a = Math.min(...pickedClips.map((c) => c.at));
    const z = Math.max(...pickedClips.map((c) => Math.max(c.at, clipEnd(c) - 1 / fpsN)));
    const mid = pickedClips.flatMap((c) => allKeyTimes(c).map((t) => tlTime(c, t))).filter((t) => t > a + kEps && t < z - kEps).sort((x, y) => x - y);
    const out = [a];
    for (const t of mid) if (t - out[out.length - 1]! > kEps) out.push(t);
    if (z - out[out.length - 1]! > kEps) out.push(z);
    return out;
  })();
  const prevT = [...kt].reverse().find((t) => t < playhead - kEps) ?? (pickedClips.length > 0 ? [...stripT].reverse().find((t) => t < playhead - kEps) : undefined);
  const nextT = kt.find((t) => t > playhead + kEps) ?? (pickedClips.length > 0 ? stripT.find((t) => t > playhead + kEps) : undefined);
  const goKey = (t: number | undefined) => {
    if (t === undefined) return;
    engine.pause();
    const i = kt.indexOf(t);
    if (pickedClips.length === 0 || i < 0) {
      // from the end of a picked strip to the next strip (or back to the previous one): it is let go and the arrows are at strip level again
      if (pickedClips.length > 0) deselect();
      glideTime(t, null);
      return say(t > playhead ? 'Next strip' : 'Previous strip');
    }
    // arriving on a key rings it, like letting go on it does
    // (it starts halfway through the glide, when the line is nearly there: waiting for the very end felt late)
    glideTime(t, null, undefined, () => i > 0 && i < kt.length - 1 && (ringedAt.current = t, setRing((r) => ({ n: (r?.n ?? 0) + 1, at: t }))));
    say(i === 0 ? 'First frame' : i === kt.length - 1 ? 'Last frame' : `Keyframe ${i} of ${kt.length - 2}`);
  };
  const playBtn = (
    <button class="play" onClick={startStop} aria-label={playing ? 'Pause' : 'Play'}>
      {playing ? <Pause /> : <Play />}
    </button>
  );
  const micBtn = (
    // only shown while recording: a plain stop button (a red square), not a switch
    <button class="tl-btn mode rec-stop" aria-label="Stop recording" onClick={stopMic}>
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
        <rect x="5" y="5" width="14" height="14" rx="2.5" fill="currentColor" />
      </svg>
    </button>
  );
  const splitBtn = (
    <button
      class="tl-btn"
      disabled={!hasSel && activeAt(clips, playhead).length === 0}
      onClick={() => {
        if (!splitAtPlayhead()) toast('Move the yellow line into this clip, away from its edges, to cut there.');
      }}
      aria-label="Split"
    >
      <GapH />
    </button>
  );
  const keyBtn = (
    <button
      class={`tl-btn ${xfOn ? 'key-on' : ''}`}
      disabled={!keyOk}
      aria-pressed={xfOn}
      aria-label={xfOn ? 'Remove keyframe' : 'Add keyframe'}
      onClick={() => (engine.pause(), toggleXfPicked(), say(xfOn ? 'Keyframe removed' : 'Keyframe'))}
    >
      <DiamondIcon on={xfOn} />
    </button>
  );

  const fitBtn = (
    <button class="tl-btn" disabled={!selClip || !hasSel || multi.length > 0 || !!media[selClip.mediaId]?.adjust} aria-label="Fit or fill" onClick={() => (engine.pause(), fitFill())}>
      <Maximize />
    </button>
  );
  const prevBtn = (
    <button class="tl-btn" disabled={prevT === undefined} onClick={() => goKey(prevT)} aria-label="Previous keyframe">
      <ArrowLeft />
    </button>
  );
  const nextBtn = (
    <button class="tl-btn" disabled={nextT === undefined} onClick={() => goKey(nextT)} aria-label="Next keyframe">
      <ArrowRight />
    </button>
  );

  const step = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200].find((s) => s * pps >= 56) ?? 1200;
  const ticks: number[] = [];
  for (let t = 0; padL + t * pps + 40 <= width; t += step) ticks.push(t);

  return (
    <div class={`tl ${move ? 'dragging' : ''} ${sizing ? 'still' : ''}`} ref={tlRoot}>
      <div class="tl-bar" {...barProps} onClickCapture={(e) => barSwallow.current && (e.preventDefault(), e.stopPropagation())}>
        {exporting ? (
          <ExportNote />
        ) : micOn ? (
          <>
            {playBtn}
            {micBtn}
            <RecNote />
          </>
        ) : (
          <>
            {playBtn}
            <BarGroup label="Keyframes and strips">
              {prevBtn}
              {keyBtn}
              {nextBtn}
            </BarGroup>
            {fitBtn}
            {splitBtn}
            <BarGroup label="History" two>
              <button class="tl-btn" disabled={!canUndo} onClick={undo} aria-label="Undo">
                <Undo />
              </button>
              <button class="tl-btn" disabled={!canRedo} onClick={redo} aria-label="Redo">
                <Redo />
              </button>
            </BarGroup>
            {zoomRoom && (
              <BarGroup label="Zoom the timeline" two>
                <button class="tl-btn" disabled={pps <= MIN_PPS + 0.01} onClick={() => zoomStep(-1)} aria-label="Zoom out">
                  <ZoomOut />
                </button>
                <button class="tl-btn" disabled={pps >= MAX_PPS - 0.01} onClick={() => zoomStep(1)} aria-label="Zoom in">
                  <ZoomIn />
                </button>
              </BarGroup>
            )}
          </>
        )}
      </div>
      {carrying === 'strip' && <DropTargets opt={dropOpt} noReplace={groupOf(selected).some((c) => !media[c.mediaId] || !!media[c.mediaId]!.adjust)} />}
      {fly &&
        createPortal(
          <div class="tray-flying strip-fly" style={{ left: `${fly.x}px`, top: `${fly.y}px` }} aria-hidden="true">
            {(() => {
              const lead = clips[move?.index ?? selected];
              const url = lead ? thumbUrl(lead.mediaId) : undefined;
              const n = carriedIds().length;
              return (
                <>
                  <div class="tray-thumb" style={url ? { backgroundImage: `url("${url}")` } : undefined} />
                  {n > 1 && <span class="tray-count num">{n}</span>}
                </>
              );
            })()}
          </div>,
          document.body,
        )}
      {cards.current &&
        createPortal(
          <>
            {cards.current.list.map((c) => {
              const url = thumbUrl(c.mediaId);
              const n = cards.current!.list.length;
              const m = media[c.mediaId];
              const hidden = cards.current!.mode !== 'home' && !c.lead;
              return (
                <div
                  key={c.id}
                  class={`strip-clip lifted carry-card ${cards.current!.mode} ${cards.current!.glide ? 'glide' : ''} ${m?.kind === 'audio' ? 'audio' : ''}`}
                  style={{ left: `${c.x}px`, top: `${c.y}px`, width: `${c.w}px`, height: `${c.h}px`, opacity: hidden ? 0 : undefined }}
                  aria-hidden="true"
                >
                  {url && <span class="strip-thumb" style={{ backgroundImage: `url("${url}")` }} />}
                  {c.lead && n > 1 && cards.current!.mode === 'follow' && <span class="tray-count num">{n}</span>}
                </div>
              );
            })}
            {cards.current.copies.map((c) => (
              <div key={`copy-${c.id}`} class="strip-clip carry-card copy" style={{ left: `${c.x}px`, top: `${c.y}px`, width: `${c.w}px`, height: `${c.h}px` }} aria-hidden="true">
                {thumbUrl(c.mediaId) && <span class="strip-thumb" style={{ backgroundImage: `url("${thumbUrl(c.mediaId)}")` }} />}
              </div>
            ))}
          </>,
          document.body,
        )}
      <div class="tl-wrap">
        <div class={`tl-scroll ${fit || fz ? 'fit' : ''}`} ref={scroller} onScroll={onScroll} onPointerDown={boxDown} onPointerMove={boxMove} onPointerUp={boxUp} onPointerCancel={boxUp}>
          <div class="tl-inner" style={{ width: `${width}px`, minHeight: `${height}px` }} onClick={(e) => e.target === e.currentTarget && deselect()}>
            <div class="tl-ruler" style={{ height: `${RULER}px` }} {...barProps}>
              {ticks.map((t) => (
                <span key={t} class="tl-tick num" style={{ left: `${padL + t * pps}px` }}>
                  {timeShow === 'frames' ? Math.round(t * fps) : fmtTime(t, 0)}
                </span>
              ))}
            </div>
            <div class="tl-void" style={{ left: 0, width: `${padL}px` }} />
            <div class="tl-void" style={{ left: `${padL + Math.max(total, trimEnd) * pps}px`, right: 0 }} />
            {fit &&
              (() => {
                // more lanes of the same size beyond the free ones, as many as the room shows (the first and the last are cut off by the edge)
                const out: preact.JSX.Element[] = [];
                const step = ROW + GAP;
                for (let k = 1; tops[0]! - k * step + ROW > RULER && k < 40; k++) out.push(<div key={`pt${k}`} class={`tl-lane pad ${(lanes[0]! + k) % 2 === 0 ? '' : 'alt'} ${lanes[0]! + k < 0 ? 'sound' : ''}`} style={{ top: `${tops[0]! - k * step}px`, height: `${ROW}px` }} aria-hidden="true"><span class="tl-lane-name">{lanes[0]! + k}</span></div>);
                const last = tops.length - 1;
                for (let k = 1; tops[last]! + laneH[last]! + GAP + (k - 1) * step < viewH - 4 && k < 40; k++) out.push(<div key={`pb${k}`} class={`tl-lane pad ${(lanes[last]! - k) % 2 === 0 ? '' : 'alt'} ${lanes[last]! - k < 0 ? 'sound' : ''}`} style={{ top: `${tops[last]! + laneH[last]! + GAP + (k - 1) * step}px`, height: `${ROW}px` }} aria-hidden="true"><span class="tl-lane-name">{lanes[last]! - k}</span></div>);
                return out;
              })()}
            {lanes.map((track, row) => (
              <div key={track} data-track={track} class={`tl-lane ${track % 2 === 0 ? '' : 'alt'} ${track < 0 ? 'sound' : ''} ${move?.track === track ? 'target' : ''}`} style={{ top: `${rowTop(row)}px`, height: `${laneH[row]}px` }} onClick={(e) => laneTap(e, track)}>
                <span class="tl-lane-name">{track}</span>
              </div>
            ))}
            {gap && gapRow >= 0 && (() => {
              // the bin sits in the middle of the part of the red box you can actually see
              const bl = padL + gap.from * pps;
              const bw = (gap.to - gap.from) * pps;
              const v0 = playhead * pps;
              const lo = Math.max(bl, v0);
              const hi = Math.min(bl + bw, v0 + viewW);
              const mid = hi > lo ? (lo + hi) / 2 - bl : bw / 2;
              const trashX = bw <= 40 ? bw / 2 : Math.max(20, Math.min(bw - 20, mid)); // a box narrower than the bin holds it dead centre
              // nothing on any lane in that time: closing it moves every strip after it, so the red box spans all the lanes (the bin stays on the lane that was tapped)
              const eps = 1e-6;
              const everywhere = !gap.lane && !clips.some((c) => c.at < gap.to - eps && clipEnd(c) > gap.from + eps);
              // ...from the highest to the lowest layer that has a strip (the empty spare layers above and below are left out), and always the tapped one
              let r0 = gapRow;
              let r1 = gapRow;
              if (everywhere) lanes.forEach((tr, row) => clips.some((c) => c.track === tr) && ((r0 = Math.min(r0, row)), (r1 = Math.max(r1, row))));
              const top0 = rowTop(r0);
              const full = rowTop(r1) + laneH[r1]! - top0;
              return (
              <div class={`tl-gap ${gap.lane ? 'lane' : ''} ${everywhere ? 'all' : ''}`} style={{ left: `${padL + gap.from * pps}px`, width: `${(gap.to - gap.from) * pps}px`, top: `${top0}px`, height: `${full}px` }} onClick={gap.lane ? () => removeLane() : undefined}>
                <button class="gap-trash" style={{ left: `${trashX}px`, top: `${rowTop(gapRow) - top0 + laneH[gapRow]! / 2}px` }} aria-label={gap.lane ? `Remove empty lane ${gap.track}` : `Remove the ${fmtTime(gap.to - gap.from)} gap`} onClick={(e) => (gap.lane ? (e.stopPropagation(), removeLane()) : removeGap())}>
                  <Trash />
                </button>
              </div>
              );
            })()}
            {box && <div class="tl-box" style={{ left: `${Math.min(box.x0, box.x1)}px`, top: `${Math.min(box.y0, box.y1)}px`, width: `${Math.abs(box.x1 - box.x0)}px`, height: `${Math.abs(box.y1 - box.y0)}px` }} />}
            {trimGuide != null && <div class="snap-guide" style={{ left: `${padL + trimGuide * pps}px` }} />}
            {move?.guide != null && <div class="snap-guide" style={{ left: `${padL + move.guide * pps}px` }} />}
            {slip != null && trim && clips[slip] && (() => {
              const c = clips[slip]!;
              const m = media[c.mediaId];
              const row = lanes.indexOf(c.track);
              if (row < 0) return null;
              const dur = m?.duration ?? c.end;
              return <div class="slip-ghost" style={{ left: `${padL + c.at * pps - (trim.start / c.speed) * pps}px`, top: `${rowTop(row)}px`, width: `${(dur / c.speed) * pps}px`, height: `${laneH[row]}px` }} />;
            })()}
            {clips.map((c, i) => {
              const m = media[c.mediaId];
              const lead = move ? clips[move.index] : undefined;
              const follows = !!move && !!lead && move.index !== i && multi.includes(c.id) && multi.includes(lead.id);
              const moving = move?.index === i || follows;
              const tr = trim?.index === i ? trim : null;
              const at = follows ? c.at + (move!.at - lead!.at) : moving ? move!.at : (tr?.at ?? c.at);
              const start = tr?.start ?? c.start;
              const end = tr?.end ?? c.end;
              const track = moving && !follows ? move!.track : c.track;
              const row = lanes.indexOf(track);
              if (row < 0) return null;
              const top = follows ? Math.max(RULER, rowTop(row) + (move!.top - rowTop(lanes.indexOf(lead!.track)))) : moving ? move!.top : rowTop(row);
              const url = thumbUrl(c.mediaId);
              const p = progress[c.mediaId];
              const audio = isAudio(m);
              const w = Math.max(14, ((end - start) / c.speed) * pps);
              const inMulti = multi.includes(c.id);
              const on = multi.length > 0 ? inMulti : i === selected;
              const baking = bakes[keyOf(c)];
              const kfMode = on && handles && multi.length === 0 && !moving;
              const rows = kfMode ? animatedRows(c) : [];
              const rowH = rows.length > 1 ? KH : ROW;
              const wave = audio ? waves[c.mediaId] : undefined;
              return (
                <button
                  key={c.id}
                  role="option"
                  aria-selected={on}
                  class={`strip-clip ${on ? 'on' : ''} ${inMulti ? 'multi' : ''} ${moving ? 'lifted' : ''} ${moving && (fly || cards.current) ? 'flown' : ''} ${audio ? 'audio' : ''} ${m?.text ? 'texty' : ''} ${m?.solid ? 'solid' : ''} ${m?.adjust ? 'adjust' : ''} ${baking !== undefined ? 'baking' : ''} ${p !== undefined ? 'generating' : ''} ${on && handles && multi.length === 0 ? 'edit' : ''} ${slippable(m) ? 'vid' : ''} ${snapAt != null && Math.abs(c.at - snapAt) < 0.02 ? 'snap-l' : ''} ${snapAt != null && Math.abs(c.at + clipDuration(c) - snapAt) < 0.02 ? 'snap-r' : ''}`}
                  style={{ left: `${padL + at * pps}px`, top: `${top}px`, width: `${w}px`, height: `${moving ? ROW : kfMode && rows.length > 1 ? laneH[row] : units[row]! < 1 ? laneH[row] : ROW}px`, ...(m?.solid ? { background: m.solid } : {}) }}
                  onPointerDown={down(i)}
                  onPointerMove={onMove}
                  onPointerUp={up}
                  onPointerCancel={up}
                  onContextMenu={(e) => e.preventDefault()}
                  onClick={() => {
                    if (swallow.current) return;
                    engine.pause();
                    if (getState().multi.length > 0) return toggleMulti(i);
                    // 1st tap: picks the strip and the yellow line glides to its start. Taps after that switch between select mode and edit mode;
                    // going into edit mode also zooms the strip to the middle of the timeline (leaving it keeps the zoom as it is)
                    if (!on) {
                      selectClip(i, { keepPlayhead: true });
                      return glideTo(i);
                    }
                    if (!getState().handles) {
                      set({ handles: true });
                      return glideTo(i);
                    }
                    set({ handles: false });
                  }}
                >
                  {wave && <Wave peaks={wave} from={start} to={end} width={w} />}
                  {baking !== undefined && (
                    <span class="strip-pie" style={{ left: `${pieX(padL + at * pps, w)}px` }} title="Preparing the sound for the preview">
                      <Pie value={baking} size={Math.max(14, Math.min(22, ROW - 10))} />
                    </span>
                  )}
                  {url && !m?.text && rows.length < 2 && <span class="strip-thumb" style={{ backgroundImage: `url("${url}")`, backgroundPosition: `${((c.start - start) / c.speed) * pps}px center` }} />}
                  {!kfMode && ROW >= 30 && (
                    <span class="strip-time num">
                      {c.speed !== 1 ? `${c.speed}× · ` : ''}
                      {fmtTime((end - start) / c.speed)}
                    </span>
                  )}
                  {!kfMode && <span class="strip-label num">{(m?.name ?? '') + (p !== undefined ? ` (generating preview ${Math.round(p * 100)}%)` : '')}</span>}
                  {rows.map((r, k) => (
                    <span key={r} class="kf-row" style={{ top: `${k * rowH}px`, height: `${rowH}px` }} aria-hidden="true">
                      <span class="kf-line" />
                      <span class="kf-name" style={{ left: `${Math.max(22, Math.min(w - 74, playhead * pps - (padL + at * pps) + 10))}px` }}>{KEY_LABEL[r]}</span>
                      {rowTimes(c, r).map((t) => {
                        const x = ((t - start) / c.speed) * pps;
                        if (x < -1 || x > w + 1) return null;
                        const hit = Math.abs(tlTime(c, t) - playhead) < 0.5 / Math.max(1, fps);
                        const caught = snapAt != null && Math.abs(tlTime(c, t) - snapAt) < 1e-4;
                        const rung = ring != null && Math.abs(tlTime(c, t) - ring.at) < 1e-4;
                        return (
                          <i key={caught ? `${t}p${pulseN}` : t} class={`kf ${hit ? 'hit' : ''} ${caught ? 'caught' : ''}`} style={{ left: `${x}px` }}>
                            {rung && <b key={ring.n} class="kf-ring" />}
                          </i>
                        );
                      })}
                    </span>
                  ))}
                  {!kfMode && !moving && on && hasKeys(c) && (
                    <span class="kf-row sum" style={{ top: 0, height: '100%' }} aria-hidden="true">
                      {allKeyTimes(c).map((t) => {
                        const x = ((t - start) / c.speed) * pps;
                        if (x < -1 || x > w + 1) return null;
                        const caught = snapAt != null && Math.abs(tlTime(c, t) - snapAt) < 1e-4;
                        const rung = ring != null && Math.abs(tlTime(c, t) - ring.at) < 1e-4;
                        return (
                          <i key={caught ? `${t}p${pulseN}` : t} class={`kf ${caught ? 'caught' : ''}`} style={{ left: `${x}px` }}>
                            {rung && <b key={ring.n} class="kf-ring" />}
                          </i>
                        );
                      })}
                    </span>
                  )}
                  {on && handles && !moving && (
                    <>
                      <span class="trim-h left" onPointerDown={trimDown(i, 'left')} onPointerMove={trimMove} onPointerUp={trimUp} onPointerCancel={trimUp} onClick={(e) => e.stopPropagation()} />
                      <span class="trim-h right" onPointerDown={trimDown(i, 'right')} onPointerMove={trimMove} onPointerUp={trimUp} onPointerCancel={trimUp} onClick={(e) => e.stopPropagation()} />
                    </>
                  )}
                </button>
              );
            })}
            {recording && lanes.indexOf(-1) >= 0 && (
              <div class="rec-outline" style={{ left: `${padL + recording.at * pps}px`, top: `${rowTop(lanes.indexOf(-1))}px`, width: `${Math.max(3, (playhead - recording.at) * pps)}px`, height: `${laneH[lanes.indexOf(-1)]}px` }} />
            )}
            {ghosts.map((g, k) => {
              const row = lanes.indexOf(g.track);
              if (row < 0) return null;
              return <div key={`g${k}`} class="drop-ghost" style={{ left: `${padL + g.at * pps}px`, top: `${rowTop(row)}px`, width: `${g.dur * pps}px`, height: `${laneH[row]}px` }} aria-hidden="true" />;
            })}
          </div>
        </div>
        <div class="tl-time num" style={{ left: `${padL}px` }} aria-live="off">
          {timeShow === 'frames' ? Math.round(playhead * fps) : timeShow === 'both' ? fmtTimecode(playhead, fps) : fmtTime(playhead, 2)}
        </div>
        <div class="tl-playhead" style={{ left: `${padL}px` }} />
      </div>
    </div>
  );
}

/** The loudness outline of the part of a sound file that the strip shows. */
function Wave({ peaks, from, to, width }: { peaks: Uint8Array; from: number; to: number; width: number }) {
  const a = Math.max(0, Math.floor(from * PEAKS_PER_SEC));
  const b = Math.min(peaks.length, Math.ceil(to * PEAKS_PER_SEC));
  const n = b - a;
  if (n < 2) return null;
  // no more than about one bar per 1.5 px
  const group = Math.max(1, Math.floor(n / Math.max(8, width / 1.5)));
  const top: string[] = [];
  const bottom: string[] = [];
  for (let i = 0, x = 0; i < n; i += group, x++) {
    let v = 0;
    for (let k = i; k < Math.min(n, i + group); k++) v = Math.max(v, peaks[a + k]!);
    const h = (v / 255) * 46 + 1;
    top.push(`${x},${50 - h}`);
    bottom.unshift(`${x},${50 + h}`);
  }
  const cols = top.length;
  return (
    <svg class="strip-wave" viewBox={`0 0 ${cols - 1} 100`} preserveAspectRatio="none" aria-hidden="true">
      <polygon points={[...top, ...bottom].join(' ')} />
    </svg>
  );
}
