import { say } from './hud.ts';
import { useEffect, useRef, useState } from 'preact/hooks';
import { ASPECT_VALUE, IDENTITY_VIEW, baseScale, fillZoom, nearestAspect, normAngle, outputSize } from './geometry.ts';
import { autoOutline, renderSolid, renderText } from './text.ts';
import { IMAGE_MAX_SECONDS, decodeImage, dropAllMedia, dropMedia, isAudioFile, isImageFile, probeAudio, mediaBlob, newId, probeImage, probeVideo, registerMedia, setPhotoPreviewPx, UnsupportedMediaError } from './media.ts';
import { setAwakeMode } from './wake.ts';
import { applyReduceMotion } from './motion.ts';
import { computePeaks } from './wave.ts';
import { onProxyProgress, onProxyWork, queueProxy, setProxyOrder } from './proxy.ts';
import { clearSaved, loadSaved, requestPersistence, saveMedia, saveProject } from './persist.ts';
import { applyPatch, hasKeyAt, resolveClip, sameKey, splitKeys, srcTime, toggleValueKey, toggleXfKey, clean as cleanKeys } from './keys.ts';
import { activeAt, clipDuration, clipEnd, endOfTrack, overwriteOverlaps, freeTrack, laneRemovable, optimizeLanes, removeLane as removeLaneFrom, resolveOverlaps, settleAt, MAX_SPEED, MIN_CLIP, MIN_SPEED, removeGap as removeGapFrom, stackTracks, totalOf, type Gap } from './timeline.ts';
import { NO_FX } from './layers.ts';
import { DEFAULT_SETTINGS, emptyProject, type Clip, type Fx, type ExportSettings, type MediaInfo, type Project, type TextLayout, type View } from './types.ts';

export type Tool = 'replace' | 'speed' | 'audio' | 'look' | 'effects' | 'clip' | 'text' | 'color' | 'font' | 'outline' | 'appearance' | 'tools';
export type Sheet = 'none' | 'export' | 'settings' | 'canvas' | 'help' | 'import';

export interface Toast {
  text: string;
  action?: { label: string; run: () => void };
}

export interface State {
  project: Project;
  selected: number;
  /** ids of the strips picked together (hold a strip, let go): the tools then change all of them */
  multi: string[];
  /** the preview fills the screen: only the few editing buttons stay */
  focus: boolean;
  /** an export is running: the sheet cannot be swapped for another */
  exporting: boolean;
  /** how far the running export is (the middle bar shows it) */
  exportProgress: import('./exporter.ts').ExportProgress | null;
  tool: Tool;
  /** timeline seconds */
  playhead: number;
  playing: boolean;
  busy: string | null;
  toast: Toast | null;
  sheet: Sheet;
  ready: boolean;
  /** a small preview copy is being made in the background */
  preparing: boolean;
  /** the tab drawer that is raised over the timeline, or null when only the tab bar shows */
  drawer: Tool | null;
  /** an empty stretch picked on the timeline (red box with a trash icon) */
  gap: Gap | null;
  /** the interface is held still for a moment (after Optimize timeline) so the change can be seen */
  locked: boolean;
  /** for a moment after a gap is closed, strips glide to their new places */
  slide: boolean;
  /** the selected strip shows its trim handles */
  handles: boolean;
  /** files waiting in the Import tab to be dragged onto the timeline or the preview */
  tray: File[];
  /** the mic button in the middle bar is on: playing records a voice on the timeline */
  micOn: boolean;
  /** an Import card is being carried over the app */
  carrying: false | 'tray' | 'strip';
  /** the box that takes a paste by hand (the clipboard could not be read by the button) is open */
  /** a voice is being recorded onto the timeline; the take began at `at` seconds */
  recording: { at: number } | null;
  /** the crop handles are shown on the preview */
  boxMode: boolean;
  /** the chroma key colour is being picked: a tap on the picture takes the colour under it */
  keyPick: boolean;
  /** the text clip being edited (index), or null when a new text is being made */
  textEdit: number | null;
  /** 0..1 per sound key while a clip's sound is being prepared for the preview */
  bakeProgress: Record<string, number>;
  /** loudness outlines of audio files, by media id */
  waves: Record<string, Uint8Array>;
  /** 0..1 per media id while its preview copy is waiting or being made */
  proxyProgress: Record<string, number>;
  /** settings of the app itself (not of one project) */
  prefs: AppPrefs;
  /** the preview is silent (the export is not): a switch of the middle bar, not saved */
  muted: boolean;
  canUndo: boolean;
  canRedo: boolean;
}

export interface AppPrefs {
  /** how long a picture shows by default, seconds */
  imageSeconds: number;
  /** long side of the small preview copy of a video, pixels (used from the next start of the app) */
  /** preview above the timeline, beside it, or by the shape of the window */
  layout: 'auto' | 'rows' | 'columns';
  previewLong: number;
  /** frames per second of the small preview copies of videos (needs a restart) */
  previewFps: number;
  /** long side of the picture the preview draws for a photo, pixels (used from the next start of the app) */
  photoLong: number;
  /** keep the screen on: always, only while exporting / making preview copies, or never */
  awake: 'on' | 'work' | 'off';
  /** what playback does at the end of the timeline */
  onEnd: 'pause' | 'stop' | 'loop' | 'return';
  /** height of the strips on the timeline, 1 = normal (used when rowAuto is off) */
  rowScale: number;
  /** strips are sized so every shown lane fits */
  rowAuto: boolean;
  /** an experimental texture over the timeline while it is scrolled or zoomed */
  /** draw every finger, pen and mouse pointer and log what the page receives (for screen recordings) */
  debug: boolean;
  /** the Debug view switch is shown in Settings (unlocked by typing a secret word as the file name in the Export tab) */
  debugUnlocked: boolean;
  /** vibrate on holds, double taps and snaps (devices that support it) */
  haptics: boolean;
  /** the playhead's time: seconds with decimals, a frame number, or seconds with the frame inside that second (like 0:03:12) */
  timeShow: 'seconds' | 'frames' | 'both';
  /** slides, fades and glides of the interface jump straight to where they end */
  reduceMotion: boolean;
}

export const DEFAULT_PREFS: AppPrefs = { imageSeconds: 2, layout: 'auto', previewLong: 240, previewFps: 30, photoLong: 360, awake: 'work', onEnd: 'pause', rowScale: 1, rowAuto: true, haptics: true, timeShow: 'seconds', reduceMotion: false, debug: false, debugUnlocked: false };

function loadAppPrefs(): AppPrefs {
  try {
    const raw = localStorage.getItem('pocket-cut-nla:app-settings');
    if (raw) {
      const p = { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<AppPrefs>) };
      p.imageSeconds = Math.min(10, Math.max(1, Math.round(p.imageSeconds * 10) / 10 || DEFAULT_PREFS.imageSeconds));
      if (![240, 360, 720].includes(p.photoLong)) p.photoLong = p.photoLong > 720 ? 720 : DEFAULT_PREFS.photoLong; // 1080 was dropped
      if (![15, 30, 60].includes(p.previewFps)) p.previewFps = 30;
      if (!['auto', 'rows', 'columns'].includes(p.layout)) p.layout = 'auto';
      return p;
    }
  } catch {
    /* defaults */
  }
  return { ...DEFAULT_PREFS };
}

let state: State = {
  project: freshProject(),
  selected: -1,
  multi: [],
  focus: false,
  exporting: false,
  exportProgress: null,
  tool: 'speed',
  playhead: 0,
  playing: false,
  busy: null,
  toast: null,
  sheet: 'none',
  ready: false,
  preparing: false,
  drawer: null,
  gap: null,
  keyPick: false,
  locked: false,
  slide: false,
  handles: false,
  tray: [],
  micOn: false,
  carrying: false,
  recording: null,
  boxMode: false,
  textEdit: null,
  proxyProgress: {},
  bakeProgress: {},
  waves: {},
  prefs: loadAppPrefs(),
  muted: false,
  canUndo: false,
  canRedo: false,
};

/** the preview sizes this run of the app uses: a change in Settings is picked up at the next start (changing them live would blank the timeline) */
const bootPrefs = { previewLong: state.prefs.previewLong, previewFps: state.prefs.previewFps, photoLong: state.prefs.photoLong };
setPhotoPreviewPx(bootPrefs.photoLong);

const subs = new Set<() => void>();
export const getState = (): State => state;

/** the window (ms) in which a second tap makes a double tap */
export const DOUBLE_MS = 260;
export function set(patch: Partial<State>): void {
  state = { ...state, ...patch };
  subs.forEach((f) => f());
}

/** a listener called after every change of the state (used by the debug view); returns the way to stop */
export function onChange(f: () => void): () => void {
  subs.add(f);
  return () => void subs.delete(f);
}

export function useStore<T>(select: (s: State) => T): T {
  const ref = useRef(select);
  ref.current = select;
  const [value, setValue] = useState(() => select(state));
  useEffect(() => {
    const f = () => setValue(() => ref.current(state));
    subs.add(f);
    f();
    return () => void subs.delete(f);
  }, []);
  return value;
}

let toastTimer = 0;
export function toast(text: string, action?: Toast['action'], ms = 5000): void {
  set({ toast: { text, action } });
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => set({ toast: null }), ms);
}

// ---------- remembered export settings ----------

/** The export settings the person used last, or the defaults. Never throws (storage can be blocked). */
export function loadPrefs(): ExportSettings {
  try {
    const raw = localStorage.getItem('pocket-cut-nla:export-settings');
    if (raw) return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<ExportSettings>) };
  } catch {
    /* storage unavailable or corrupt: use defaults */
  }
  return { ...DEFAULT_SETTINGS };
}

function savePrefs(s: ExportSettings): void {
  try {
    localStorage.setItem('pocket-cut-nla:export-settings', JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

function freshProject(): Project {
  return { ...emptyProject(), settings: loadPrefs() };
}

// ---------- project edits ----------

interface Snapshot {
  clips: Clip[];
  media: Project['media'];
}
const past: Snapshot[] = [];
const future: Snapshot[] = [];
let lastKey = '';
let lastAt = 0;
const HISTORY_MAX = 60;

const snap = (p: Project): Snapshot => ({ clips: p.clips, media: p.media });
const flags = () => ({ canUndo: past.length > 0, canRedo: future.length > 0 });

/** Every media file that undo or redo could bring back; its stored copy must not be pruned. */
export function mediaInHistory(): Set<string> {
  const ids = new Set<string>();
  for (const s of [...past, ...future]) for (const c of s.clips) ids.add(c.mediaId);
  return ids;
}

/**
 * Applies a change to the project. Changes to clips go into the undo history; a run of changes of the
 * same kind (dragging a slider, moving a picture) within a moment counts as one step.
 */
function edit(fn: (p: Project) => Project, opts: { key?: string; history?: boolean } = {}): void {
  const before = state.project;
  const project = { ...fn(before), updated: Date.now() };
  const selected = Math.min(state.selected, project.clips.length - 1);
  if (opts.history !== false && project.clips !== before.clips) {
    const now = Date.now();
    const merge = opts.key !== undefined && opts.key === lastKey && now - lastAt < 700;
    if (!merge) {
      past.push(snap(before));
      if (past.length > HISTORY_MAX) past.shift();
      future.length = 0;
    }
    lastKey = opts.key ?? '';
    lastAt = now;
  }
  const multi = state.multi.filter((id) => project.clips.some((c) => c.id === id));
  set({ project, selected, multi: multi.length === state.multi.length ? state.multi : multi, playhead: Math.min(state.playhead, totalOf(project.clips)), ...flags() });
}

function restoreSnapshot(s: Snapshot): void {
  const project = { ...state.project, clips: s.clips, media: s.media, updated: Date.now() };
  const selected = Math.min(state.selected, project.clips.length - 1);
  lastKey = '';
  const multi = state.multi.filter((id) => project.clips.some((c) => c.id === id));
  set({ project, selected, multi: multi.length === state.multi.length ? state.multi : multi, playhead: Math.min(state.playhead, totalOf(project.clips)), ...flags() });
}

export function undo(): void {
  say('Undo');
  const s = past.pop();
  if (!s) return;
  future.push(snap(state.project));
  restoreSnapshot(s);
}

export function redo(): void {
  say('Redo');
  const s = future.pop();
  if (!s) return;
  past.push(snap(state.project));
  restoreSnapshot(s);
}

function clearHistory(): void {
  past.length = 0;
  future.length = 0;
  lastKey = '';
  set(flags());
}

export function setPrefs(patch: Partial<AppPrefs>): void {
  const prefs = { ...state.prefs, ...patch };
  set({ prefs });
  setAwakeMode(prefs.awake);
  applyReduceMotion(prefs.reduceMotion);
  try {
    localStorage.setItem('pocket-cut-nla:app-settings', JSON.stringify(prefs));
  } catch {
    /* ignore */
  }
}

const SHARED: (keyof Clip)[] = ['volume', 'speed', 'keepPitch', 'opacity', 'grade', 'fx', 'afx'];
export function updateClip(index: number, patch: Partial<Clip>): void {
  const id = state.project.clips[index]?.id;
  // with several strips picked, the sound, speed and look settings reach all of them
  const all = id !== undefined && state.multi.includes(id) && Object.keys(patch).every((k) => SHARED.includes(k as keyof Clip));
  const touched = state.project.clips.filter((c, i) => (all ? state.multi.includes(c.id) : i === index)).map((c) => c.id);
  const timing = 'speed' in patch || 'start' in patch || 'end' in patch || 'at' in patch;
  const fps = state.project.settings.fps;
  const ph = state.playhead;
  edit(
    (p) => {
      // animated values take the change as a key at the yellow line (see keys.ts); everything else is written as it is
      const next = p.clips.map((c, i) => ((all ? state.multi.includes(c.id) : i === index) ? applyPatch(c, patch, srcTime(c, ph), sameKey(c, fps)) : c));
      // a strip that grows (slower speed, longer trim) into its neighbour goes to the next lane out, pushing what it lands on
      return { ...p, clips: timing ? resolveOverlaps(next, touched) : next };
    },
    { key: `${all ? 'multi' : index}:${Object.keys(patch).join()}` },
  );
}

/** the clip as it looks at the yellow line (animated values worked out); the same object when nothing is animated */
export const clipAt = (s: State, i: number): Clip | undefined => {
  const c = s.project.clips[i];
  return c && c.keys ? resolveClip(c, s.playhead) : c;
};

/** whether a picked strip is under the yellow line; when none is, it stays picked but its box and tools are put away (there is nothing to see or change there) */
export const selectionHere = (s: State): boolean => {
  const ids = s.multi.length > 0 ? s.multi : [s.project.clips[s.selected]?.id];
  return s.project.clips.some((c) => ids.includes(c.id) && s.playhead >= c.at - 1e-9 && s.playhead < clipEnd(c) - 1e-9);
};

/** a strip with a picture of its own to place: not a sound, and not an adjustment layer (those have no position, size or crop to key) */
export const hasTransform = (s: State, c: Clip): boolean => {
  const m = s.project.media[c.mediaId];
  return !!m && m.kind !== 'audio' && !m.adjust;
};

/** the keyframe button: a picked strip with a transform is under the yellow line */
export const keyHere = (s: State): boolean => {
  const ids = s.multi.length > 0 ? s.multi : [s.project.clips[s.selected]?.id];
  return s.project.clips.some((c) => ids.includes(c.id) && hasTransform(s, c) && s.playhead >= c.at - 1e-9 && s.playhead < clipEnd(c) - 1e-9);
};

/** whether the yellow line is inside the clip (keys can only be set there) */
export const insideClip = (c: Clip, t: number): boolean => t >= c.at - 1e-6 && t <= clipEnd(c) + 1e-6;

/** adds a key for the placement and crop at the yellow line, or removes the one that is there */
export function toggleXf(index: number): void {
  const c = state.project.clips[index];
  if (!c || !insideClip(c, state.playhead)) return;
  const t = srcTime(c, state.playhead);
  const eps = sameKey(c, state.project.settings.fps);
  edit((p) => ({ ...p, clips: p.clips.map((x, i) => (i === index ? toggleXfKey(x, t, eps) : x)) }));
}

/** like toggleXf for every picked strip under the yellow line: when all of them have a key there they lose it, otherwise those without one get it */
export function toggleXfPicked(): void {
  const ids = state.multi.length > 0 ? state.multi : [state.project.clips[state.selected]?.id];
  const ph = state.playhead;
  const fps = state.project.settings.fps;
  const cs = state.project.clips.filter((c) => ids.includes(c.id) && insideClip(c, ph) && hasTransform(state, c));
  if (cs.length === 0) return;
  const has = (c: Clip) => hasKeyAt(c.keys?.xf, srcTime(c, ph), sameKey(c, fps));
  const allOn = cs.every(has);
  const touch = new Set(cs.filter((c) => has(c) === allOn).map((c) => c.id));
  edit((p) => ({ ...p, clips: p.clips.map((x) => (touch.has(x.id) ? toggleXfKey(x, srcTime(x, ph), sameKey(x, fps)) : x)) }));
}

/** adds a key for one value at the yellow line (the value it has there), or removes the key that is there */
export function toggleValue(index: number, name: import('./types.ts').KeyName): void {
  const c = state.project.clips[index];
  if (!c || !insideClip(c, state.playhead)) return;
  const t = srcTime(c, state.playhead);
  const eps = sameKey(c, state.project.settings.fps);
  edit((p) => ({ ...p, clips: p.clips.map((x, i) => (i === index ? toggleValueKey(x, name, t, eps) : x)) }));
}

/** Places several strips on the canvas at once (a group transform), as one undo step. */
export function setViews(entries: [number, View][]): void {
  if (entries.length === 0) return;
  const byId = new Map(entries.map(([i, v]) => [state.project.clips[i]?.id, v] as const));
  const fps = state.project.settings.fps;
  const ph = state.playhead;
  edit((p) => ({ ...p, clips: p.clips.map((c) => (byId.has(c.id) ? applyPatch(c, { view: byId.get(c.id)! }, srcTime(c, ph), sameKey(c, fps)) : c)) }), { key: `views:${[...byId.keys()].join()}` });
}

export function setSpeed(index: number, speed: number): void {
  updateClip(index, { speed: Math.min(MAX_SPEED, Math.max(MIN_SPEED, Math.round(speed * 100) / 100)) });
}

/** Turns the clip a quarter turn clockwise about the middle of the canvas. */
export function quarterTurn(index: number): void {
  const c = state.project.clips[index];
  if (!c) return;
  const rot = normAngle(Math.round(c.view.rot / 90) * 90 + 90);
  updateClip(index, { view: { ...c.view, rot } });
}

export function resetView(index: number): void {
  updateClip(index, { view: { ...IDENTITY_VIEW } });
}

export function setTrim(index: number, start: number, end: number): void {
  const c = state.project.clips[index];
  const m = c && state.project.media[c.mediaId];
  if (!c || !m) return;
  const s = Math.max(0, Math.min(start, m.duration - MIN_CLIP));
  const e = Math.min(m.duration, Math.max(end, s + MIN_CLIP));
  updateClip(index, { start: s, end: e });
}

/** Moves a clip on the timeline: new start time and lane. */
/** strips that were dropped before time zero: everything moves later so the first strip starts at 0:00 again (and the yellow line moves with the footage) */
function shiftToZero(clips: Clip[]): { clips: Clip[]; by: number } {
  const lo = clips.reduce((m, c) => Math.min(m, c.at), 0);
  if (lo > -1e-6) return { clips, by: 0 };
  const by = Math.round(-lo * 100) / 100;
  return { clips: clips.map((c) => ({ ...c, at: Math.round((c.at + by) * 100) / 100 })), by };
}

export function moveClipTo(index: number, at: number, track: number): void {
  const c = state.project.clips[index];
  if (!c) return;
  const when = Math.round(at * 100) / 100; // may be before 0: it is evened out below
  // dropped on top of another strip: it goes to the next free lane instead
  const others = state.project.clips.filter((_, i) => i !== index);
  const dur = clipDuration(c);
  const flush = settleAt(others, at, dur, track, -Infinity);
  const next = { at: flush ?? when, track };
  if (next.at === c.at && next.track === c.track) return;
  // dropped on another strip: this one goes to the next lane out, and whatever it lands on is pushed out in turn
  // dropped on another strip: the strip underneath is trimmed (dragging cuts, it does not push)
  let by = 0;
  edit((p) => {
    const r = shiftToZero(overwriteOverlaps(p.clips.map((x, i) => (i === index ? { ...x, ...next } : x)), [c.id], newId));
    by = r.by;
    return { ...p, clips: r.clips };
  }, { key: `move:${index}` });
  if (by) set({ playhead: Math.round((state.playhead + by) * 100) / 100 });
  const ni = state.project.clips.findIndex((x) => x.id === c.id);
  if (ni !== index && ni >= 0) set({ selected: ni }); // strips that were covered are gone: the index moved
}

export function deselect(): void {
  if (state.selected < 0 && !state.gap && !state.drawer && state.multi.length === 0) return;
  set({ selected: -1, multi: [], gap: null, handles: false, boxMode: false, drawer: null });
}

/** Puts strips at one time, each on a layer of its own (pictures from lane 0 up, sounds from lane -1 down): what letting strips go over the preview does. */
export function stackClips(ids: string[], at: number): void {
  const cs = state.project.clips;
  const group = ids.map((id) => cs.find((c) => c.id === id)).filter((c): c is Clip => !!c);
  if (group.length === 0) return;
  const rest = cs.filter((c) => !ids.includes(c.id));
  const assign = new Map<string, number>();
  for (const base of [0, -1]) {
    const part = group.filter((c) => (state.project.media[c.mediaId]?.kind === 'audio') === (base === -1));
    if (part.length === 0) continue;
    const tracks = stackTracks(rest, part.map((c) => ({ at, dur: clipDuration(c) })), base);
    part.forEach((c, k) => assign.set(c.id, tracks[k]!));
  }
  edit((p) => ({ ...p, clips: overwriteOverlaps(p.clips.map((c) => (assign.has(c.id) ? { ...c, at, track: assign.get(c.id)! } : c)), ids, newId) }), { key: 'stage' });
  const last = state.project.clips.findIndex((c) => c.id === ids[ids.length - 1]);
  if (last >= 0) set({ selected: last });
}

/** Moves every picked strip by the same time and lane distance as the dragged one. */
export function moveMulti(index: number, at: number, track: number): void {
  const lead = state.project.clips[index];
  if (!lead) return;
  const ids = targets().map((i) => state.project.clips[i]!.id);
  const group = state.project.clips.filter((c) => ids.includes(c.id));
  let dAt = at - lead.at;
  const dTrack = track - lead.track;
  if (Math.abs(dAt) < 1e-6 && dTrack === 0) return;
  let by = 0;
  edit((p) => {
    const order = [...group].sort((a, b) => Math.abs(a.track) - Math.abs(b.track) || a.at - b.at).map((c) => c.id);
    const moved = p.clips.map((c) => (ids.includes(c.id) ? { ...c, at: Math.round((c.at + dAt) * 100) / 100, track: c.track + dTrack } : c));
    void order;
    const r = shiftToZero(overwriteOverlaps(moved, ids, newId));
    by = r.by;
    return { ...p, clips: r.clips };
  }, { key: 'move:multi' });
  if (by) set({ playhead: Math.round((state.playhead + by) * 100) / 100 });
  const ni = state.project.clips.findIndex((x) => x.id === lead.id);
  if (ni >= 0 && ni !== state.selected) set({ selected: ni });
}

/** Selects a clip and brings the position marker into it, so it shows in the preview. */
export function selectClip(index: number, opts: { keepPlayhead?: boolean } = {}): void {
  const c = state.project.clips[index];
  if (!c) return;
  const inside = state.playhead >= c.at - 1e-6 && state.playhead < clipEnd(c);
  set({ selected: index, multi: [], sheet: 'none', playhead: inside || opts.keepPlayhead ? state.playhead : c.at, gap: null, handles: state.selected === index ? state.handles : false, boxMode: state.selected === index ? state.boxMode : false });
}

/** Starts (or extends) the multi-selection with this strip. */
export function enterMulti(index: number): void {
  const c = state.project.clips[index];
  if (!c) return;
  set({ selected: index, multi: [c.id], gap: null, drawer: null, sheet: 'none', handles: false, boxMode: false });
}

/** Picks exactly these strips (box select). */
export function setMulti(ids: string[]): void {
  const idx = state.project.clips.map((c, i) => (ids.includes(c.id) ? i : -1)).filter((i) => i >= 0);
  if (idx.length === 0) return;
  set({ multi: ids, selected: idx[idx.length - 1]!, gap: null, drawer: null, sheet: 'none', handles: false, boxMode: false });
}

/** In multi-selection a tap adds a strip or takes it out again. */
export function toggleMulti(index: number): void {
  const c = state.project.clips[index];
  if (!c) return;
  const has = state.multi.includes(c.id);
  const multi = has ? state.multi.filter((x) => x !== c.id) : [...state.multi, c.id];
  if (multi.length === 0) return deselect();
  const last = has ? state.project.clips.findIndex((x) => x.id === multi[multi.length - 1]) : index;
  set({ multi, selected: last });
}

/** Indices of the strips an action works on: the multi-selection, or the one selected strip. */
export function targets(): number[] {
  const { multi, selected, project } = state;
  if (multi.length > 0) return project.clips.map((c, i) => (multi.includes(c.id) ? i : -1)).filter((i) => i >= 0);
  return project.clips[selected] ? [selected] : [];
}

/** how many lanes the copies of these strips move out by (the whole group by the fewest lanes that leave every copy on free ground) */
export function duplicateShift(picked: Clip[]): number {
  // Copies of strips that all sit below lane 0 go up to lane 0 instead of further down, so a new copy is always on top of the stack where it is seen
  const below = picked.every((c) => c.track < 0);
  const hit = (a: Clip, b: Clip) => a.at < clipEnd(b) - 1e-6 && b.at < clipEnd(a) - 1e-6;
  const free = (shift: number) => picked.every((f) => !state.project.clips.some((o) => o.track === f.track + shift && hit({ ...f, track: f.track + shift }, o)));
  let d = below ? -Math.max(...picked.map((f) => f.track)) : 1; // below: the top copy lands on lane 0
  while (d < 400 && !free(d)) d++;
  return d;
}

/** the strips an action started from a strip works on: the multi-selection when the strip is in it, else the strip alone */
export function groupOf(index: number): Clip[] {
  const c = state.project.clips[index];
  if (!c) return [];
  return state.multi.includes(c.id) ? state.project.clips.filter((x) => state.multi.includes(x.id)) : [c];
}

export function duplicateClip(index: number): void {
  say('Duplicate');
  const idx = state.multi.length > 0 ? targets() : [index];
  const picked = idx.map((i) => state.project.clips[i]).filter((c): c is Clip => !!c);
  if (picked.length === 0) return;
  // the copies sit at the same time and keep their order and spacing
  const d = duplicateShift(picked);
  const copies = picked.map((c) => ({ ...c, id: newId(), track: c.track + d }));
  edit((p) => ({ ...p, clips: [...p.clips, ...copies] }));
  const first = state.project.clips.length - copies.length;
  if (copies.length === 1) set({ selected: first });
  else set({ selected: first, multi: copies.map((c) => c.id) });
}

/** strips copied with the Copy button: a paste puts them at the yellow line with their spacing kept */
let copied: Clip[] = [];
export const hasCopied = (): boolean => copied.length > 0;
export function forgetCopied(): void {
  copied = [];
}

export function copyClips(): void {
  const picked = targets().map((i) => state.project.clips[i]).filter((c): c is Clip => !!c);
  if (picked.length === 0) return;
  copied = picked.map((c) => ({ ...c }));
  say(picked.length === 1 ? 'Copied' : `Copied ${picked.length} strips`);
}

/** pastes the copied strips; the first one starts at the yellow line, the others keep their distance, on the same lanes or the closest free ones */
export function pasteCopied(): void {
  if (copied.length === 0) return;
  const base = Math.min(...copied.map((c) => c.at));
  const fresh = copied.map((c) => ({ ...c, id: newId(), at: Math.max(0, state.playhead + (c.at - base)) }));
  const hit = (a: Clip, b: Clip) => a.at < clipEnd(b) - 1e-6 && b.at < clipEnd(a) - 1e-6;
  const free = (shift: number) => fresh.every((f) => !state.project.clips.some((o) => o.track === f.track + shift && hit({ ...f, track: f.track + shift }, o)));
  let d = 0;
  while (d < 400 && !free(d)) d++;
  const made = fresh.map((f) => ({ ...f, track: f.track + d }));
  edit((p) => ({ ...p, clips: [...p.clips, ...made] }));
  const first = state.project.clips.length - made.length;
  set({ selected: first, multi: made.length > 1 ? made.map((c) => c.id) : [], handles: false, drawer: null, gap: null });
  say(made.length === 1 ? 'Pasted' : `Pasted ${made.length} strips`);
}

/** Deletes the selected strip, or every strip of the multi-selection. What came after stays where it is. */
export function deleteClip(index: number): void {
  say('Delete');
  const ids = (state.multi.length > 0 ? targets() : [index]).map((i) => state.project.clips[i]?.id).filter((x): x is string => !!x);
  if (ids.length === 0) return;
  // the file stays in memory and storage while undo could still bring the clip back.
  // the space stays empty: closing a gap is one tap on it, so the person decides
  edit((p) => ({ ...p, clips: p.clips.filter((x) => !ids.includes(x.id)) }));
  set({ drawer: null, boxMode: false, handles: false, selected: -1, multi: [], gap: null });
}

/** The look the last text was made with: the next new text starts from it. */
export interface TextStyle {
  color: string;
  font: string;
  outline: string;
  width: number;
}
export function loadTextStyle(): TextStyle {
  const d: TextStyle = { color: '#ffffff', font: 'sans', outline: '#000000', width: 14 };
  try {
    const raw = localStorage.getItem('pocket-cut-nla:text-style');
    if (raw) {
      const o = JSON.parse(raw) as Partial<TextStyle>;
      return { color: typeof o.color === 'string' ? o.color : d.color, font: typeof o.font === 'string' ? o.font : d.font, outline: typeof o.outline === 'string' ? o.outline : d.outline, width: typeof o.width === 'number' ? o.width : d.width };
    }
  } catch {
    /* defaults */
  }
  return d;
}
function saveTextStyle(t: TextStyle): void {
  try {
    localStorage.setItem('pocket-cut-nla:text-style', JSON.stringify(t));
  } catch {
    /* ignore */
  }
}

/** keeps text and color changes in order, since rendering takes a moment */
let chain: Promise<void> = Promise.resolve();

async function textMedia(text: string, st: TextStyle, layout?: TextLayout, draft = false): Promise<MediaInfo> {
  const r = await renderText(text, st.color, st.font, st.outline, st.width, layout, draft);
  const id = newId();
  registerMedia(id, r.blob, null, { name: text.slice(0, 24), bitmap: r.bitmap });
  const name = text.split('\n')[0]!.slice(0, 24) || 'Text';
  // a draft is not saved: the sharp picture that replaces it a moment later is
  if (!draft) void saveMedia(id, { blob: r.blob, name, thumb: null });
  return { id, name, duration: IMAGE_MAX_SECONDS, width: r.width, height: r.height, hasAudio: false, kind: 'image', text, textColor: st.color, textFont: st.font, textOutline: st.outline, textWidth: st.width, textScale: r.scale, textBox: r.box, ...(layout && Object.keys(layout).length ? { textLayout: layout } : {}) };
}

/** A new text ("Text", in the last used style) at the position marker, on the first free lane from 0 up. */
export type AddMode = 'end' | 'playhead' | 'time' | 'replace';
/** where and for how long a new text or color clip goes: after the last strip, as a layer at the yellow line, or in place of the selected strip */
/**
 * Replacing a strip keeps everything of it that still applies to the new media: look, effects, opacity,
 * volume, position on the canvas, crop, and the speed of a video or sound.
 */
function carried(old: Clip, oldMedia: MediaInfo | undefined, next: MediaInfo, base: Clip): Clip {
  const out: Clip = { ...base, volume: old.volume, keepPitch: old.keepPitch };
  const oldVisual = !!oldMedia && oldMedia.kind !== 'audio';
  const nextVisual = next.kind !== 'audio';
  if (oldVisual && nextVisual) {
    if (old.opacity !== undefined) out.opacity = old.opacity;
    if (old.grade) out.grade = old.grade;
    if (old.fx) out.fx = old.fx;
    const generated = next.text !== undefined || next.solid !== undefined;
    out.view = generated ? { ...base.view, x: old.view.x, y: old.view.y, rot: old.view.rot } : { ...old.view };
    const oldGenerated = oldMedia!.text !== undefined || oldMedia!.solid !== undefined;
    if (old.crop && !generated && !oldGenerated) out.crop = old.crop;
  }
  if (next.kind !== 'image' && oldMedia && oldMedia.kind !== 'image') out.speed = old.speed;
  return out;
}

/** the time covered by the picked strip(s), or null when nothing is picked */
function pickedSpan(): { at: number; dur: number } | null {
  const clips = state.project.clips;
  const picked = state.multi.length > 0 ? clips.filter((c) => state.multi.includes(c.id)) : clips[state.selected] ? [clips[state.selected]!] : [];
  if (!picked.length) return null;
  const from = Math.min(...picked.map((c) => c.at));
  const to = Math.max(...picked.map((c) => clipEnd(c)));
  if (to - from <= 0.05) return null;
  return { at: Math.round(from * 100) / 100, dur: Math.round((to - from) * 100) / 100 };
}

/** the strips Replace works on: all picked strips, or the selected one */
function replacing(): Clip[] {
  const clips = state.project.clips;
  if (state.multi.length > 0) return clips.filter((c) => state.multi.includes(c.id));
  return clips[state.selected] ? [clips[state.selected]!] : [];
}

function placeNew(mode: AddMode): { at: number; track: number; dur: number; olds?: Clip[] } {
  const olds = mode === 'replace' ? replacing() : [];
  if (olds.length) return { at: olds[0]!.at, track: olds[0]!.track, dur: clipDuration(olds[0]!), olds };
  const dur = state.prefs.imageSeconds;
  // something picked: a new text or color covers exactly the picked strips, on a lane above everything (like an adjustment layer)
  const span = mode === 'playhead' || mode === 'time' ? pickedSpan() : null;
  if (span) return { at: span.at, track: state.project.clips.reduce((m, c) => Math.max(m, c.track), 0) + 1, dur: span.dur };
  if (mode === 'end') return { at: totalOf(state.project.clips), track: 0, dur };
  return { at: state.playhead, track: freeTrack(state.project.clips, state.playhead, dur, 0), dur };
}

export async function addTextClip(mode: AddMode = 'playhead', text = 'Text'): Promise<void> {
  const st = loadTextStyle();
  const info = await textMedia(text, st);
  const { at, track, dur, olds } = placeNew(mode);
  // replacing: every replaced strip gets its own new strip at its time and lane (the same text for all)
  const make = (old?: Clip): Clip => {
    const c: Clip = { id: newId(), mediaId: info.id, start: 0, end: old ? clipDuration(old) : dur, speed: 1, view: { ...IDENTITY_VIEW, zoom: 0.8 }, volume: 1, keepPitch: true, at: old ? old.at : at, track: old ? old.track : track };
    return old ? carried(old, state.project.media[old.mediaId], info, c) : c;
  };
  const fresh = olds?.length ? olds.map(make) : [make()];
  const gone = new Set((olds ?? []).map((c) => c.id));
  const index = state.project.clips.filter((c) => !gone.has(c.id)).length;
  edit((p) => ({ ...p, media: { ...p.media, [info.id]: info }, clips: [...p.clips.filter((c) => !gone.has(c.id)), ...fresh] }));
  if (fresh.length > 1) {
    setMulti(fresh.map((c) => c.id));
    set({ drawer: 'appearance', tool: 'appearance', handles: true });
  } else {
    selectClip(index);
    set({ drawer: 'text', tool: 'text', handles: true });
  }
}

/** Changes the text, color, font or outline of a text clip. The picture is drawn again; its size on the canvas stays. */
/** a change of layout: a field set to null goes back to its default (box: null = the picture fits the words again) */
export type TextLayoutPatch = { [K in keyof TextLayout]?: TextLayout[K] | null };
type TextPatch = Partial<TextStyle> & { text?: string; layout?: TextLayoutPatch; /** where the middle of the picture goes, as view.x / view.y (a box that grows on one side) */ at?: { x: number; y: number } };
const pendingText = new Map<string, TextPatch>();
const withLayout = (base: TextLayout | undefined, patch: TextLayoutPatch | undefined): TextLayout | undefined => {
  if (!patch) return base;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (v === null || v === undefined) delete out[k];
    else out[k] = v;
  }
  return Object.keys(out).length ? (out as TextLayout) : undefined;
};
/** whether the waiting redraw of a text may be a quick draft (every change that is waiting for it is one) */
const pendingDraft = new Map<string, boolean>();
/** after the last draft of a drag the sharp picture is drawn */
const settleTimers = new Map<string, number>();
/**
 * `draft`: a change that comes in a stream (a slider or a handle being dragged). It is drawn small and without packing it as a file, which is
 * several times faster; the sharp picture follows a moment after the last change.
 */
export function editText(index: number, patchIn: TextPatch, draft = false): Promise<void> {
  const target = state.project.clips[index];
  if (!target) return chain;
  return queueText(target.id, patchIn, draft);
}
function queueText(id: string, patchIn: TextPatch, draft: boolean): Promise<void> {
  clearTimeout(settleTimers.get(id));
  settleTimers.delete(id);
  // while a redraw is queued or running, newer changes are merged into one waiting job: dragging a slider
  // quickly draws the picture for the last position, not once for every position on the way
  const waiting = pendingText.has(id);
  const before = pendingText.get(id);
  pendingDraft.set(id, (waiting ? pendingDraft.get(id) ?? false : true) && draft);
  pendingText.set(id, { ...before, ...patchIn, ...(before?.layout || patchIn.layout ? { layout: { ...before?.layout, ...patchIn.layout } } : {}) });
  if (waiting) return chain;
  chain = chain.then(async () => {
    const patch = pendingText.get(id) ?? patchIn;
    const asDraft = pendingDraft.get(id) ?? false;
    pendingText.delete(id);
    pendingDraft.delete(id);
    const c = state.project.clips.find((x) => x.id === id);
    const m = c && state.project.media[c.mediaId];
    if (!c || !m || m.text === undefined) return;
    const st: TextStyle = { color: m.textColor ?? '#ffffff', font: m.textFont ?? 'sans', outline: m.textOutline ?? autoOutline(m.textColor ?? '#ffffff'), width: m.textWidth ?? 14, ...(({ color, font, outline, width }) => ({ ...(color !== undefined && { color }), ...(font !== undefined && { font }), ...(outline !== undefined && { outline }), ...(width !== undefined && { width }) }))(patch) };
    // a new text color on a text that still had the automatic outline keeps it automatic
    if (patch.color && patch.outline === undefined && (m.textOutline ?? autoOutline(m.textColor ?? '#ffffff')) === autoOutline(m.textColor ?? '#ffffff')) st.outline = autoOutline(patch.color);
    const layout = withLayout(m.textLayout, patch.layout);
    const info = await textMedia(patch.text ?? m.text, st, layout, asDraft);
    const now = state.project.clips.findIndex((x) => x.id === c.id);
    const cur = state.project.clips[now];
    if (!cur) return;
    const out = outputSize(state.project);
    const keep = (baseScale(m.width, m.height, out.w, out.h) * (m.textScale ?? 1)) / (baseScale(info.width, info.height, out.w, out.h) * (info.textScale ?? 1));
    saveTextStyle(st);
    edit((p) => ({ ...p, media: { ...p.media, [info.id]: info }, clips: p.clips.map((x, i) => (i === now ? { ...x, mediaId: info.id, crop: undefined, view: { ...x.view, ...(patch.at ?? {}), zoom: x.view.zoom * keep } } : x)) }), { key: `text:${c.id}` });
    if (asDraft) settleTimers.set(id, window.setTimeout(() => void queueText(id, {}, false), 280));
  });
  return chain;
}

/** A flat color picture ("color"), the length of a picture, at the position marker. */
export async function addSolid(color: string, mode: AddMode = 'playhead'): Promise<void> {
  // a new color clip has the shape of the canvas
  const o = outputSize(state.project);
  const r = await renderSolid(color, 64, Math.max(8, Math.round((64 * o.h) / o.w)));
  const id = newId();
  registerMedia(id, r.blob, null, { name: 'Color', bitmap: r.bitmap });
  void saveMedia(id, { blob: r.blob, name: 'Color', thumb: null });
  const info: MediaInfo = { id, name: 'Color', duration: IMAGE_MAX_SECONDS, width: r.width, height: r.height, hasAudio: false, kind: 'image', solid: color };
  const { at, track, dur, olds } = placeNew(mode);
  const out = outputSize(state.project);
  const make = (old?: Clip): Clip => {
    const c: Clip = { id: newId(), mediaId: id, start: 0, end: old ? clipDuration(old) : dur, speed: 1, view: { ...IDENTITY_VIEW, zoom: fillZoom(r.width, r.height, 0, out.w, out.h) }, volume: 1, keepPitch: true, at: old ? old.at : at, track: old ? old.track : track };
    return old ? carried(old, state.project.media[old.mediaId], info, c) : c;
  };
  const fresh = olds?.length ? olds.map(make) : [make()];
  const gone = new Set((olds ?? []).map((c) => c.id));
  const index = state.project.clips.filter((c) => !gone.has(c.id)).length;
  edit((p) => ({ ...p, media: { ...p.media, [id]: info }, clips: [...p.clips.filter((c) => !gone.has(c.id)), ...fresh] }));
  if (fresh.length > 1) setMulti(fresh.map((c) => c.id));
  else selectClip(index);
  set({ drawer: 'color', tool: 'color', handles: true });
}

/**
 * An adjustment layer: a strip with no picture whose Look and Effects apply to everything on the lanes below it, for as long as it lasts.
 * It starts at the yellow line, on a new lane above everything, and runs to the end of the timeline (or the length of a picture).
 */
export async function addAdjustment(): Promise<void> {
  const o = outputSize(state.project);
  const r = await renderSolid('#000000', 16, Math.max(2, Math.round((16 * o.h) / o.w)));
  const id = newId();
  registerMedia(id, r.blob, null, { name: 'Adjustment', bitmap: r.bitmap });
  void saveMedia(id, { blob: r.blob, name: 'Adjustment', thumb: null });
  const info: MediaInfo = { id, name: 'Adjustment', duration: IMAGE_MAX_SECONDS, width: r.width, height: r.height, hasAudio: false, kind: 'image', adjust: true };
  const clips = state.project.clips;
  // nothing picked: the whole timeline; one strip (or several, gaps between them or not): exactly the time they cover
  const picked = state.multi.length > 0 ? clips.filter((c) => state.multi.includes(c.id)) : state.project.clips[state.selected] ? [state.project.clips[state.selected]!] : [];
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const from = picked.length ? Math.min(...picked.map((c) => c.at)) : 0;
  const to = picked.length ? Math.max(...picked.map((c) => clipEnd(c))) : totalOf(clips);
  const at = r2(from);
  const dur = to - from > 0.05 ? r2(to - from) : state.prefs.imageSeconds;
  const track = clips.reduce((m, c) => Math.max(m, c.track), 0) + 1;
  const clip: Clip = { id: newId(), mediaId: id, start: 0, end: dur, speed: 1, view: { ...IDENTITY_VIEW }, volume: 1, keepPitch: true, at, track };
  const index = clips.length;
  edit((p) => ({ ...p, media: { ...p.media, [id]: info }, clips: [...p.clips, clip] }));
  selectClip(index, { keepPlayhead: true });
  set({ sheet: 'none', handles: false, drawer: null });
}

export function setSolidColor(index: number, color: string): Promise<void> {
  chain = chain.then(async () => {
    const c = state.project.clips[index];
    const m = c && state.project.media[c.mediaId];
    if (!c || !m || m.solid === undefined) return;
    const r = await renderSolid(color, m.width, m.height);
    const id = newId();
    registerMedia(id, r.blob, null, { name: 'Color', bitmap: r.bitmap });
    void saveMedia(id, { blob: r.blob, name: 'Color', thumb: null });
    const info: MediaInfo = { ...m, id, solid: color };
    const now = state.project.clips.findIndex((x) => x.id === c.id);
    if (now < 0) return;
    edit((p) => ({ ...p, media: { ...p.media, [id]: info }, clips: p.clips.map((x, i) => (i === now ? { ...x, mediaId: id } : x)) }), { key: `solid:${c.id}` });
  });
  return chain;
}

/** Cuts at the position marker: the selected strip(s), or every strip under the marker when nothing is selected. */
export function splitAtPlayhead(): boolean {
  const { project, playhead } = state;
  let ids = targets().map((i) => project.clips[i]!.id);
  const single = state.multi.length === 0 && ids.length === 1;
  if (ids.length === 0) ids = activeAt(project.clips, playhead).map((i) => project.clips[i]!.id);
  const cuts = new Map<string, number>();
  for (const id of ids) {
    const c = project.clips.find((x) => x.id === id);
    if (!c) continue;
    const local = playhead - c.at;
    if (local <= 0 || local >= clipDuration(c)) continue;
    const cut = c.start + local * c.speed;
    if (cut - c.start < MIN_CLIP || c.end - cut < MIN_CLIP) continue;
    cuts.set(id, cut);
  }
  if (cuts.size === 0) return false;
  say('Split');
  let secondId = '';
  edit((p) => ({
    ...p,
    clips: p.clips.flatMap((c) => {
      const cut = cuts.get(c.id);
      if (cut === undefined) return [c];
      const [kl, kr] = splitKeys(c, cut);
      const second = cleanKeys({ ...c, id: newId(), start: cut, at: playhead, keys: kr });
      if (single) secondId = second.id;
      return [cleanKeys({ ...c, end: cut, keys: kl }), second];
    }),
  }));
  if (single) set({ selected: state.project.clips.findIndex((c) => c.id === secondId) });
  else set({ selected: -1, multi: [], handles: false, drawer: null });
  return true;
}

/** the canvas shape was picked by hand on an empty project: the first picture added must not change it */
let canvasChosen = false;

export function setSettings(patch: Partial<ExportSettings>): void {
  if (patch.aspect !== undefined && state.project.clips.length === 0) canvasChosen = true;
  edit((p) => ({ ...p, settings: { ...p.settings, ...patch } }), { history: false });
  savePrefs(state.project.settings);
}

export function setName(name: string): void {
  edit((p) => ({ ...p, name }), { history: false });
}

// ---------- import ----------

/** opts.track: the files follow one another on that lane (when it suits their kind); opts.stack: as layers, all starting at the yellow line */

/** a file that was read and registered before it was placed (the files waiting in the Import tray): its small preview copy is already being made */
interface Prepared {
  id: string;
  info: MediaInfo;
  thumb: Blob | null;
}
const prepared = new WeakMap<File, Promise<Prepared>>();
const used = new WeakSet<File>();
function preparedFor(file: File, wantId?: string): Promise<Prepared> {
  let p = prepared.get(file);
  if (!p) {
    p = (async () => {
      const id = wantId ?? newId();
      const image = isImageFile(file);
      const audio = !image && isAudioFile(file);
      let info: MediaInfo;
      let thumb: Blob | null;
      if (image) {
        const r = await probeImage(file, id);
        info = r.info;
        thumb = r.thumb;
        registerMedia(id, file, thumb, { name: file.name, bitmap: r.bitmap, photo: true });
      } else if (audio) {
        const r = await probeAudio(file, id);
        info = r.info;
        thumb = r.thumb;
        registerMedia(id, file, thumb, { name: file.name });
      } else {
        const r = await probeVideo(file, id);
        info = r.info;
        thumb = r.thumb;
        registerMedia(id, file, thumb, { name: file.name });
      }
      queueProxy(id, info, bootPrefs.previewLong, bootPrefs.previewFps);
      return { id, info, thumb };
    })();
    prepared.set(file, p);
    p.catch(() => prepared.delete(file));
  }
  return p;
}
/** starts reading the waiting files one after the other, so that videos get their preview copies while the person is still deciding where to put them */
export async function prepareFiles(files: File[]): Promise<void> {
  for (const f of files) {
    if (prepared.has(f) && used.has(f)) continue;
    await preparedFor(f).catch(() => undefined);
  }
}
/** the waiting files are being placed now: they must not be forgotten when the tray closes */
export function claimPrepared(files: File[]): void {
  for (const f of files) used.add(f);
}
/** the waiting files were not used after all */
export function discardPrepared(files: File[]): void {
  for (const f of files) {
    if (used.has(f)) continue;
    const p = prepared.get(f);
    prepared.delete(f);
    void p?.then((r) => dropMedia(r.id)).catch(() => undefined);
  }
}

export async function importFiles(files: File[], mode: AddMode = 'end', opts: { track?: number; at?: number; stack?: boolean } = {}): Promise<void> {
  if (files.length === 0) return;
  // replacing: the first file takes the place of the selected strip
  const olds = mode === 'replace' ? replacing() : [];
  const replaced = olds[0];
  if (mode === 'replace') files = files.slice(0, 1);
  const added: Clip[] = [];
  // dropped at a place on a lane (opts.at): like 'on current time' but starting there, on that lane
  const placed = opts.at !== undefined && opts.track !== undefined;
  if (placed) mode = 'time';
  let cursor = placed ? opts.at! : state.playhead;
  const media: Project['media'] = {};
  let failed = 0;
  let lastError = '';
  let covering = false; // one picture over the picked strips: its lane is already chosen
  for (let i = 0; i < files.length; i++) {
    const file = files[i]!;
    const image = isImageFile(file);
    const audio = !image && isAudioFile(file);
    set({ busy: files.length > 1 ? `Reading ${i + 1} of ${files.length}…` : image ? 'Reading picture…' : audio ? 'Reading sound…' : 'Reading video…' });
    try {
      const r = await preparedFor(file);
      const id = r.id;
      const info: MediaInfo = r.info;
      const thumb: Blob | null = r.thumb;
      used.add(file);
      prepared.delete(file);
      media[id] = info;
      const base = audio ? state.project.clips.reduce((m, c) => Math.min(m, c.track), state.project.clips.length ? Infinity : 0) : 0; // sounds start on the lowest lane in use
      let end = image ? Math.min(info.duration, state.prefs.imageSeconds) : info.duration;
      let at: number;
      let track = base;
      if (replaced) {
        at = replaced.at;
        track = replaced.track;
      } else if ((mode === 'playhead' || mode === 'time') && !placed && image && files.length === 1 && pickedSpan()) {
        // one picture while strips are picked: it covers exactly them, on a lane above everything
        const span = pickedSpan()!;
        covering = true;
        at = span.at;
        end = span.dur;
        track = state.project.clips.reduce((m, c) => Math.max(m, c.track), 0) + 1;
      } else if (mode === 'playhead') {
        // as layers: every file starts at the yellow line, each on its own lane; the lanes are settled for the whole group afterwards
        at = Math.round(state.playhead * 100) / 100;
      } else if (mode === 'time') {
        // on current time: one file after another from the yellow line; the lane is settled for the whole group afterwards
        at = Math.round(cursor * 100) / 100;
        cursor = at + end;
        if (placed) track = opts.track!;
      } else if (opts.track !== undefined) {
        // a lane that was aimed at: the files follow one another on it, whatever their kind
        track = opts.track;
        at = endOfTrack([...state.project.clips, ...added], track);
      } else {
        // after the last strip of the whole timeline
        at = totalOf([...state.project.clips, ...added]);
      }
      const freshFor = (old?: Clip): Clip => ({ id: newId(), mediaId: id, start: 0, end: old && !audio ? Math.min(end, image && old.speed ? (old.end - old.start) / old.speed : old.end - old.start) : end, speed: 1, view: { ...IDENTITY_VIEW }, volume: 1, keepPitch: true, at: old ? old.at : at, track: old ? old.track : track });
      // replacing: the one new source takes the place of every picked strip, each keeping its own look, time and lane
      if (olds.length > 0) for (const old of olds) added.push(carried(old, state.project.media[old.mediaId], info, freshFor(old)));
      else added.push(freshFor());
      void saveMedia(id, { blob: file, name: file.name, thumb });
      queueProxy(id, info, bootPrefs.previewLong, bootPrefs.previewFps);
    } catch (e) {
      failed++;
      lastError = e instanceof UnsupportedMediaError ? e.message : `Could not open "${file.name}".`;
    }
  }
  set({ busy: null });
  if (failed) toast(failed > 1 ? `${failed} files could not be opened. ${lastError}` : lastError);
  if (added.length === 0) return;
  if (mode === 'playhead') {
    // as layers: the files are a group in a block of lanes side by side. Where something is in the way the whole block moves out
    for (const [group, base] of [[added.filter((c) => media[c.mediaId]!.kind !== 'audio'), 0], [added.filter((c) => media[c.mediaId]!.kind === 'audio'), -1]] as const) {
      if (group.length === 0) continue;
      const tr = stackTracks(state.project.clips, group.map((c) => ({ at: c.at, dur: clipDuration(c) })), base);
      group.forEach((c, k) => (c.track = tr[k]!));
    }
  }
  if (mode === 'time' && !covering) {
    // the group moves as one: the first lane where none of its strips collides with something already there
    const clash = (t: number, group: Clip[]) => group.some((g) => state.project.clips.some((o) => o.track === t && g.at < clipEnd(o) - 1e-6 && o.at < clipEnd(g) - 1e-6));
    const groups = placed ? ([[added, opts.track! >= 0 ? 1 : -1, opts.track!]] as const) : ([[added.filter((c) => media[c.mediaId]!.kind !== 'audio'), 1, 0], [added.filter((c) => media[c.mediaId]!.kind === 'audio'), -1, -1]] as const);
    for (const [group, dir, from] of groups) {
      if (group.length === 0) continue;
      let t: number = from;
      if (!placed && dir === -1) {
        // sounds: the lowest lane in use if it is free there, else one step up at a time, else a new lane at the bottom
        const lo = state.project.clips.length ? state.project.clips.reduce((m, c) => Math.min(m, c.track), Infinity) : 0;
        const hi = state.project.clips.length ? state.project.clips.reduce((m, c) => Math.max(m, c.track), -Infinity) : 0;
        t = lo - 1;
        for (let x = lo; x <= hi; x++) if (!clash(x, group)) {
          t = x;
          break;
        }
      } else for (let i = 0; i < 200 && clash(t, group); i++) t += dir;
      for (const c of group) c.track = t;
    }
  }
  const firstNew = state.project.clips.length - olds.length;
  const first = state.project.clips.length === 0 && !canvasChosen ? (added.map((c) => media[c.mediaId]!).find((m) => m.kind !== 'audio') ?? null) : null;
  edit((p) => ({
    ...p,
    clips: [...p.clips.filter((c) => !olds.some((o) => o.id === c.id)), ...added],
    media: { ...p.media, ...media },
    name: first ? first.name : p.name || media[added[0]!.mediaId]!.name,
    // a new project starts with the canvas shape that suits its first picture
    settings: first ? { ...p.settings, aspect: nearestAspect(first.width, first.height) } : p.settings,
  }));
  // several files in one go are picked together, so they can be moved or changed as one
  if (added.length > 1) setMulti(added.map((c) => c.id));
  else selectClip(firstNew);
  added.forEach((c) => ensureWave(c.mediaId));
  void requestPersistence();
}

// ---------- saved project ----------

/** Brings a clip saved by an older version up to the current shape. */
function normalizeClip(raw: Clip): Clip {
  // older projects had separate Blur and Sharpen (0..1): they became one Sharpness slider (a blur of 0.25 is its -100)
  const old = raw.fx as unknown as { blur?: number; sharpen?: number; sharpness?: number; deepfry?: number } | undefined;
  if (old && old.sharpness === undefined) {
    const sharpness = (old.sharpen ?? 0) > 0 ? Math.min(1, old.sharpen!) : -Math.min(1, (old.blur ?? 0) / 0.25);
    const { blur: _b, sharpen: _s, ...rest } = old;
    void _b, void _s;
    raw = { ...raw, fx: { ...NO_FX, ...rest, sharpness, deepfry: old.deepfry ?? 0 } as Fx };
  }
  if (raw.keys?.p && ('blur' in raw.keys.p || 'sharpen' in raw.keys.p)) {
    const { blur: _b, sharpen: _s, ...p } = raw.keys.p as Record<string, unknown>;
    void _b, void _s;
    raw = { ...raw, keys: { ...raw.keys, p: p as NonNullable<Clip['keys']>['p'] } };
  }
  const o = raw as unknown as { view?: Clip['view']; rotation?: number; muted?: boolean; volume?: number; keepPitch?: boolean };
  return {
    ...raw,
    view: o.view ?? { ...IDENTITY_VIEW, rot: o.rotation === 90 ? 90 : o.rotation === 180 ? 180 : o.rotation === 270 ? -90 : 0 },
    volume: typeof o.volume === 'number' ? o.volume : o.muted ? 0 : 1,
    keepPitch: o.keepPitch ?? true,
  };
}

/** Re-reads the files from storage (a phone can drop its handle on a file while the app sleeps). */
export async function reloadMedia(): Promise<void> {
  const saved = await Promise.race([loadSaved(), new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000))]);
  if (!saved) return;
  for (const [id, m] of saved.media) {
    const info = state.project.media[id];
    if (!info || info.kind === 'image') continue;
    registerMedia(id, m.blob, m.thumb, { name: m.name, proxy: m.proxy ?? null });
  }
  set({ project: { ...state.project } });
}

export async function restore(): Promise<void> {
  // IndexedDB can hang forever in some Safari modes (for example private browsing). Don't wait for it.
  const saved = await Promise.race([loadSaved(), new Promise<null>((resolve) => setTimeout(() => resolve(null), 12000))]);
  if (saved && saved.project.clips.length > 0) {
    const usable = new Set<string>();
    for (const [id, m] of saved.media) {
      const info = saved.project.media[id];
      try {
        const bitmap = info?.kind === 'image' ? await decodeImage(m.blob) : null;
        // a copy made at another preview size (the setting was changed before this start) is made again
        const fresh = !!m.proxy && (m.proxyLong ?? 240) === bootPrefs.previewLong && (m.proxyFps ?? 30) === bootPrefs.previewFps;
        registerMedia(id, m.blob, m.thumb, { name: m.name, proxy: fresh ? m.proxy : null, bitmap, photo: info?.kind === 'image' });
        usable.add(id);
        if (info && !fresh) queueProxy(id, info, bootPrefs.previewLong, bootPrefs.previewFps);
      } catch {
        /* a picture that no longer decodes is dropped below */
      }
    }
    // older saves had 90-degree turns, a crop and a mute switch: carry over what still exists
    let run = 0;
    const clips = saved.project.clips
      .filter((c) => usable.has(c.mediaId))
      .map(normalizeClip)
      .map((c) => {
        // a project saved as a plain sequence: lay the clips end to end on the first lane
        const old = typeof (c as Partial<Clip>).at !== 'number';
        const placed = old ? { ...c, at: run, track: 0 } : c;
        run = Math.max(run, clipEnd(placed));
        return placed;
      });
    const settings = loadPrefs();
    if (!(saved.project.settings?.aspect in ASPECT_VALUE)) {
      const m = clips[0] && saved.project.media[clips[0].mediaId];
      settings.aspect = m ? nearestAspect(m.width, m.height) : '9:16';
    } else settings.aspect = saved.project.settings.aspect;
    settings.custom = saved.project.settings.custom ?? null;
    clearHistory();
    hadClips = clips.length > 0;
    set({ project: { ...saved.project, clips, settings }, selected: -1, multi: [], ready: true });
    for (const id of Object.keys(saved.project.media)) ensureWave(id);
  } else {
    set({ ready: true });
  }
}

export async function discardProject(): Promise<void> {
  dropAllMedia();
  canvasChosen = false;
  await clearSaved();
  clearHistory();
  set({ project: freshProject(), selected: -1, playhead: 0, playing: false, sheet: 'none', tool: 'speed' });
}

let saveTimer = 0;
let hadClips = false;
let lastSaved: Project | null = null;
subs.add(() => {
  if (!state.ready || state.project === lastSaved) return;
  const p = state.project;
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    lastSaved = p;
    // an empty project only wipes the saved one when this run had a project to empty: a failed read at the start must never delete what is stored
    if (p.clips.length === 0) {
      if (hadClips) void clearSaved();
    } else {
      hadClips = true;
      void saveProject(p, mediaInHistory());
    }
  }, 600);
});

export const blobFor = mediaBlob;

setAwakeMode(state.prefs.awake);
applyReduceMotion(state.prefs.reduceMotion);
onProxyWork((working) => set({ preparing: working }));
onProxyProgress((id, p) => {
  const next = { ...state.proxyProgress };
  const was = id in next;
  if (p === null) delete next[id];
  else next[id] = p;
  set({ proxyProgress: next });
  if (p !== null) window.dispatchEvent(new Event('pc-proxy-tick'));
  if (was !== (p !== null)) window.dispatchEvent(new Event('pc-proxy')); // started or finished: the preview player follows
});
setProxyOrder(() => {
  const ids = state.project.clips.map((c) => c.mediaId);
  const sel = ids[state.selected];
  return sel ? [sel, ...ids.filter((i) => i !== sel)] : ids;
});

// ---------- gaps ----------

/** Closes the picked gap: later clips move earlier, and the ones that would collide hop to the next free lane. */
export function removeGap(): void {
  say('Gap removed');
  const g = state.gap;
  if (!g) return;
  const sel = state.project.clips[state.selected]?.id;
  set({ slide: true });
  edit((p) => ({ ...p, clips: removeGapFrom(p.clips, g) }));
  window.setTimeout(() => set({ slide: false }), 450);
  const i = state.project.clips.findIndex((c) => c.id === sel);
  set({ gap: null, selected: i });
}

/** Takes the picked empty lane out of the stack (strips on the far side move one lane toward 0). */
export function removeLane(): void {
  say('Lane removed');
  const g = state.gap;
  if (!g || !g.lane) return;
  const sel = state.project.clips[state.selected]?.id;
  edit((p) => ({ ...p, clips: removeLaneFrom(p.clips, g.track) }));
  const i = state.project.clips.findIndex((c) => c.id === sel);
  set({ gap: null, selected: i });
}

/** Moves every strip as close to lane 0 as it can go without changing what covers what. Returns how many moved. */
export function optimizeTimeline(): number {
  const r = optimizeLanes(state.project.clips);
  if (r.moved === 0) return 0;
  edit((p) => ({ ...p, clips: optimizeLanes(p.clips).clips }));
  return r.moved;
}

/** Closes the sheet, holds the interface still for a moment, runs Optimize timeline, and lets the strips glide to their new lanes. */
export function optimizeWithFeedback(): void {
  set({ sheet: 'none', drawer: null, locked: true });
  window.setTimeout(() => {
    const n = optimizeTimeline();
    toast(n === 0 ? 'The lanes are already as tight as they can be.' : `${n} strip${n === 1 ? '' : 's'} moved to a tighter lane.`);
    window.setTimeout(() => set({ locked: false }), 500);
  }, 450);
}

export { laneRemovable };

// ---------- crop ----------

export function setCrop(index: number, crop: Clip['crop']): void {
  const empty = !crop || (crop.l === 0 && crop.t === 0 && crop.r === 0 && crop.b === 0);
  updateClip(index, { crop: empty ? undefined : crop });
}

/** Puts the picture back where it starts: centered, whole picture visible, no crop. */
export function resetTransform(index: number): void {
  const c = state.project.clips[index];
  const m = c && state.project.media[c.mediaId];
  if (!c || !m) return;
  const out = outputSize(state.project);
  const zoom = m.solid !== undefined ? fillZoom(m.width, m.height, 0, out.w, out.h) : m.text !== undefined ? 0.8 : 1;
  updateClip(index, { view: { ...IDENTITY_VIEW, zoom }, crop: undefined });
}

/**
 * Back to just imported: the picture settings, look, effects, sound settings and every animation are cleared, one strip at a time.
 * Where the strip sits and how much of it plays (position, lane, trim, speed) stays, so nothing around it has to move.
 */
export function resetClips(indices: number[]): void {
  const ids = new Set(indices.map((i) => state.project.clips[i]?.id).filter((id): id is string => !!id));
  if (ids.size === 0) return;
  const out = outputSize(state.project);
  edit((p) => ({
    ...p,
    clips: p.clips.map((c) => {
      const m = p.media[c.mediaId];
      if (!ids.has(c.id) || !m) return c;
      const zoom = m.solid !== undefined ? fillZoom(m.width, m.height, 0, out.w, out.h) : m.text !== undefined ? 0.8 : 1;
      const { opacity: _o, grade: _g, fx: _f, afx: _a, crop: _c, keys: _k, keying: _ck, ...rest } = c;
      void _o, void _g, void _f, void _a, void _c, void _k, void _ck;
      return { ...rest, view: { ...IDENTITY_VIEW, zoom }, volume: 1, keepPitch: true };
    }),
  }));
  say('Reset');
}

// ---------- waveforms ----------

const waving = new Set<string>();
/** Makes the loudness outline of a sound file in the background (once per file). */
export function ensureWave(id: string): void {
  const m = state.project.media[id];
  if (!m || m.kind !== 'audio' || state.waves[id] || waving.has(id)) return;
  const blob = mediaBlob(id);
  if (!blob) return;
  waving.add(id);
  void computePeaks(blob).then((p) => {
    waving.delete(id);
    if (p) set({ waves: { ...state.waves, [id]: p } });
  });
}

/** Ctrl+V / Cmd+V: the browser hands over the clipboard with the paste event, so no permission question is asked. Same result as Add > On current time > Clipboard. */
export async function pasteFromEvent(dt: DataTransfer | null, mode: AddMode = 'time', toTray = true): Promise<boolean> {
  if (!dt) return false;
  const files = [...dt.files].filter((f) => /^(image|video|audio)\//.test(f.type) || isImageFile(f) || isAudioFile(f));
  if (files.length) forgetCopied();
  if (files.length) return (toTray && files.length > 1 ? set({ tray: files, sheet: 'import', drawer: null }) : await importFiles(files, mode), true);
  const text = dt.getData('text/plain').trim();
  if (text) return (forgetCopied(), await addTextClip(mode, text), true);
  return false;
}

/** Pastes what is on the clipboard: a picture, video or sound becomes media, plain text becomes a text clip. */
export async function pasteClipboard(mode: AddMode, toTray = false): Promise<void> {
  try {
    if (navigator.clipboard?.read) {
      const items = await navigator.clipboard.read();
      const files: File[] = [];
      let text: string | null = null;
      for (const it of items) {
        let media = it.types.find((t) => /^(image|video|audio)\//.test(t));
        let blob: Blob | null = media ? await it.getType(media) : null;
        if (!blob) {
          // some systems name the kind of a copied file in their own way: whatever is not text is tried, and the file itself says what it is
          for (const t of it.types.filter((t) => !/^text\//.test(t))) {
            try {
              const b2 = await it.getType(t);
              if (/^(image|video|audio)\//.test(b2.type)) (blob = b2), (media = b2.type);
              if (blob) break;
            } catch {
              /* not readable */
            }
          }
        }
        if (blob && media) files.push(new File([blob], `Pasted ${files.length + 1}.${media.split('/')[1]!.split('+')[0]}`, { type: media }));
        else if (it.types.includes('text/plain')) text = await (await it.getType('text/plain')).text();
      }
      if (files.length) return void (toTray && files.length > 1 ? set({ tray: files, sheet: 'import', drawer: null }) : await importFiles(files, mode));
      if (text?.trim()) return void (await addTextClip(mode, text.trim()));
    } else if (navigator.clipboard?.readText) {
      const t = (await navigator.clipboard.readText()).trim();
      if (t) return void (await addTextClip(mode, t));
    }
    toast('Nothing readable on the clipboard. For copied files, press Ctrl+V (Cmd+V) instead.');
  } catch {
    toast('The clipboard could not be read. Allow pasting when the browser asks, then try again.');
  }
}
