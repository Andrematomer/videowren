import { InfoTip } from './InfoTip.tsx';
import { useEffect, useRef, useState } from 'preact/hooks';
import { NO_AFX, isAfx } from '../audiofx.ts';
import { NO_FX, NO_GRADE, isFx } from '../layers.ts';
import { clipAt, editText, getState, set, setSolidColor, setSpeed, targets, toggleValue, updateClip, useStore, type TextLayoutPatch, type Tool } from '../store.ts';
import { TEXT_FONTS, autoOutline } from '../text.ts';
import { MAX_SPEED, MIN_SPEED, clipDuration, fmtTime } from '../timeline.ts';
import { baseScale, outputSize } from '../geometry.ts';
import type { Afx, Fx, Grade, MediaInfo, TextLayout } from '../types.ts';
import { engine } from '../engine.ts';
import { KEY_LABEL, hasKeyAt, sameKey, srcTime } from '../keys.ts';
import type { KeyName } from '../types.ts';
import { LevelBar } from './LevelBar.tsx';
import { useSide } from '../layout.ts';
import { ToolsPanel } from './ToolsPanel.tsx';
import { micLevel } from '../recorder.ts';
import { ReplacePanel } from './ImportSheet.tsx';
import { MicIcon, SpeakerIcon, ReplaceIcon, ImportIcon, Download, Effects, ToolsIcon, Gear, Help, Look, Mute, Sound, Speed, PaintBucket, TextIcon, OutlineIcon, DiamondIcon, SquarePlus, AlignStart, AlignCenter, AlignEnd, JustifyStart, JustifyCenter, JustifyEnd, JustifyAll } from './icons.tsx';
import { Slider } from './Slider.tsx';
import { useSwap } from './swap.ts';
import { motionMs } from '../motion.ts';

const ALIGNS = [
  ['left', 'Align left', AlignStart],
  ['center', 'Center', AlignCenter],
  ['right', 'Align right', AlignEnd],
  ['justify-left', 'Justify, last row left', JustifyStart],
  ['justify-center', 'Justify, last row centered', JustifyCenter],
  ['justify-right', 'Justify, last row right', JustifyEnd],
  ['justify-all', 'Justify all rows', JustifyAll],
] as const;

const SPEEDS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4];

interface TabDef {
  key: Tool;
  name: string;
  icon: () => preact.JSX.Element;
}
const TABS: TabDef[] = [
  { key: 'replace', name: 'Replace', icon: () => <ReplaceIcon /> },
  { key: 'text', name: 'Text', icon: TextIcon },
  { key: 'color', name: 'Color', icon: () => <PaintBucket /> },
  { key: 'outline', name: 'Outline', icon: OutlineIcon },
  { key: 'appearance', name: 'Font', icon: () => <PaintBucket /> },
  { key: 'speed', name: 'Speed', icon: Speed },
  { key: 'audio', name: 'Audio', icon: Sound },
  { key: 'tools', name: 'Tools', icon: ToolsIcon },
  { key: 'look', name: 'Look', icon: Look },
  { key: 'effects', name: 'VFX', icon: Effects },
];

/** which tabs make sense for a clip of this media */
export function tabsFor(m: MediaInfo | undefined): Tool[] {
  if (!m) return [];
  if (m.adjust) return ['look', 'effects'];
  return ['replace', ...tabsOf(m)];
}
function tabsOf(m: MediaInfo): Tool[] {
  if (m.text !== undefined) return ['text', 'appearance', 'look', 'effects'];
  if (m.solid !== undefined) return ['color', 'look', 'effects'];
  if (m.kind === 'image') return ['tools', 'look', 'effects'];
  if (m.kind === 'audio') return ['speed', 'audio'];
  return m.hasAudio ? ['speed', 'audio', 'tools', 'look', 'effects'] : ['speed', 'tools', 'look', 'effects'];
}

/**
 * The strip of tabs under the timeline. Always visible with icons and names; tapping one raises its
 * drawer over the lower part of the timeline, tapping the open one (or anywhere outside) puts it away.
 */
export function TabBar() {
  const drawer = useStore((s) => s.drawer);
  const sheet = useStore((s) => s.sheet);
  const exporting = useStore((s) => s.exporting);
  const clip = useStore((s) => s.project.clips[s.selected]);
  const multi = useStore((s) => s.multi);
  const aspect = useStore((s) => s.project.settings.aspect);
  const mediaOf = useStore((s) => s.project.media);
  const clips = useStore((s) => s.project.clips);
  const playing = useStore((s) => s.playing);
  const micOn = useStore((s) => s.micOn);
  const carrying = useStore((s) => s.carrying);
  // with several strips picked, only the tabs every one of them has are shown
  const handles = useStore((s) => s.handles);
  // the clip's own tabs belong to edit mode; in select mode the tools of the project are offered
  const picked = !handles ? [] : multi.length > 0 ? clips.filter((c) => multi.includes(c.id)) : clip ? [clip] : [];
  const tabs = picked.length === 0 ? [] : TABS.map((t) => t.key).filter((k) => picked.every((c) => tabsFor(mediaOf[c.mediaId]).includes(k)) && !(k === 'text' && picked.length > 1) && k !== 'replace');
  const side = useSide();
  // going to and from the sound meter swaps the content like going from one set of tabs to another
  const sig = micOn ? 'mic' : playing ? 'level' : picked.length === 0 ? 'project' : tabs.join() || 'none';
  const { shown, cls } = useSwap({ project: picked.length === 0, tabs }, sig, 50, true); // like the middle bar: no wait, the new tabs are there at once
  const openSheet = (name: 'import' | 'help' | 'canvas' | 'settings' | 'export') => () => set({ sheet: sheet === name ? 'none' : name, drawer: null });
  // playing: nobody uses the tabs now, so the space shows how loud the sound is (and lights up red when it clips)
  if (micOn) {
    return (
      <nav class={`tabbar meter ${cls}`} aria-label="Microphone level">
        <MicIcon size={20} />
        <LevelBar read={micLevel} label="Microphone level" vertical={side} />
      </nav>
    );
  }
  if (playing) {
    return (
      <nav class={`tabbar meter ${cls}`} aria-label="Sound level">
        <SpeakerIcon size={20} />
        <LevelBar read={() => engine.level()} label="Sound level" vertical={side} />
      </nav>
    );
  }
  if (shown.project) {
    // nothing selected: the tools of the whole project (they rise over the timeline like any other tool)
    const items: { name: 'import' | 'help' | 'canvas' | 'settings' | 'export'; label: string; icon: preact.JSX.Element }[] = [
      { name: 'import', label: 'Add', icon: <SquarePlus /> },
      { name: 'canvas', label: 'Project', icon: <i class={`canvas-ico ${aspect === '1:1' ? 'sq' : aspect === '16:9' || aspect === '5:4' ? 'wide' : ''}`} aria-hidden="true" /> },
      { name: 'settings', label: 'Settings', icon: <Gear /> },
      { name: 'help', label: 'Help', icon: <Help /> },
      { name: 'export', label: 'Export', icon: <Download /> },
    ];
    return (
      <nav class={`tabbar ${cls}`} aria-label="Project tools">
        {items.map((it) => (
          <button key={it.name} class={`tab ${sheet === it.name ? 'on' : ''}`} disabled={exporting && it.name !== 'export'} aria-expanded={sheet === it.name} onClick={openSheet(it.name)}>
            {it.icon}
            <span>{it.label}</span>
          </button>
        ))}
      </nav>
    );
  }
  return (
    <nav class={`tabbar ${cls}`} aria-label="Clip tools">
      {TABS.filter((t) => shown.tabs.includes(t.key)).map((t) => (
        <button key={t.key} class={`tab ${drawer === t.key ? 'on' : ''}`} aria-expanded={drawer === t.key} onClick={() => set({ drawer: drawer === t.key ? null : t.key, tool: t.key })}>
          <t.icon />
          <span>{t.key === 'color' && picked.every((c) => mediaOf[c.mediaId]?.text !== undefined) ? 'Fill' : t.name}</span>
        </button>
      ))}
    </nav>
  );
}

/** A name that resets its slider when tapped (one tap: a second tap in a row is easy to mistake for the browser's own double-tap gestures) */
function ResetLabel({ label, onReset, changed }: { label: string; onReset: () => void; changed?: boolean }) {
  return (
    <span class={`dlabel ${changed ? 'changed' : ''}`} role="button" tabIndex={-1} onClick={onReset}>
      {label}
    </span>
  );
}

/** The system's own color picker: one swatch showing the current color. */
function ColorRow({ value, onPick, label, title }: { value: string; onPick: (c: string) => void; label: string; title?: string }) {
  const timer = useRef(0);
  const [live, setLive] = useState(value);
  useEffect(() => setLive(value), [value]);
  const pick = (c: string) => {
    setLive(c);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => onPick(c), motionMs(120));
  };
  return (
    <div class={`color-row ${title ? 'titled' : ''}`} role="group" aria-label={label}>
      {title && <span class="color-title">{title}</span>}
      <label class="swatch custom on" style={{ background: live }} aria-label={label}>
        <input type="color" value={live} onInput={(e) => pick((e.currentTarget as HTMLInputElement).value)} />
      </label>
      <span class="num dim">{live.toUpperCase()}</span>
    </div>
  );
}

export { ColorRow };

/** The text of a text strip, typed here (typing on the picture itself fought with iOS's own caret and selection gestures) */
function TextField({ index, value }: { index: number; value: string }) {
  const ta = useRef<HTMLTextAreaElement>(null);
  const timer = useRef(0);
  const [v, setV] = useState(value);
  // undo, redo or another tab changed the text from outside
  useEffect(() => {
    if (document.activeElement !== ta.current) setV(value);
  }, [value]);
  // a fresh "Text" is ready to be typed over (the phone only opens the keyboard for a tap, so there the field is just selected)
  useEffect(() => {
    const el = ta.current;
    if (!el || value !== 'Text') return;
    el.focus({ preventScroll: true });
    el.select();
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <section>
      <textarea
        ref={ta}
        class="text-field"
        value={v}
        rows={3}
        spellcheck={false}
        autocapitalize="sentences"
        aria-label="Text"
        onInput={(e) => {
          const t = (e.currentTarget as HTMLTextAreaElement).value;
          setV(t);
          clearTimeout(timer.current);
          timer.current = window.setTimeout(() => void editText(index, { text: t.trim() ? t : ' ' }), 90);
        }}
      />
    </section>
  );
}

/** The panel of the open tab. It sits over the timeline instead of pushing the rest of the screen up. */
export function Drawer() {
  const tool = useStore((s) => s.drawer);
  const index = useStore((s) => s.selected);
  const clip = useStore((s) => clipAt(s, s.selected));
  const media = useStore((s) => (s.project.clips[s.selected] ? s.project.media[s.project.clips[s.selected]!.mediaId] : undefined));
  const playhead = useStore((s) => s.playhead);
  const fps = useStore((s) => s.project.settings.fps);
  const here = useStore((s) => s.handles);
  const picks = useStore((s) => s.multi.length);
  const close = () => set({ drawer: null });
  // the outline slider follows the finger at once; the picture catches up and may lag behind, but the thumb never replays old positions
  const [ow, setOw] = useState<number | null>(null);
  const owSeq = useRef(0);
  // the layout sliders of a text (size, line spacing, letter spacing) show the value being dragged while the picture is drawn again
  const [lv, setLv] = useState<Partial<Record<'size' | 'line' | 'letter', number>>>({});
  const lvSeq = useRef(0);
  const each = (fn: (i: number) => void) => (targets().length > 1 ? targets() : [index]).forEach(fn);
  // the panel stays for a moment after it is closed, so it can slide out
  const [last, setLast] = useState<Tool | null>(null);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (tool) {
      setLast(tool);
      setLeaving(false);
      return;
    }
    if (!last) return;
    setLeaving(true);
    const id = window.setTimeout(() => (setLast(null), setLeaving(false)), 170);
    return () => clearTimeout(id);
  }, [tool]);
  const shown = tool ?? last;
  const sw = useSwap(shown, shown ?? '', 60, true); // switching tabs: the new panel is there in the same frame (a very short settle, nothing waits)

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  // the selection moved to a clip this tab does not suit: show the first tab that does
  const ok = tabsFor(media);
  useEffect(() => {
    if (tool && clip && media && !ok.includes(tool)) set({ drawer: ok.find((k) => k !== 'replace') ?? ok[0] ?? null });
  });
  // the yellow line left the strip: its picture is not on screen, so its tools are put away
  useEffect(() => {
    if (tool && !here) set({ drawer: null });
  }, [here, tool]);

  if (!shown || !clip || !media || !ok.includes(shown) || !here) return null;
  const tab = sw.shown ?? shown;
  const dur = clipDuration(clip);
  const pct = Math.round(clip.volume * 100);
  const setVol = (v: number) => updateClip(index, { volume: Math.min(4, Math.max(0, v / 100)) });
  const grade: Grade = clip.grade ?? NO_GRADE;
  const setGrade = (patch: Partial<Grade>) => {
    const g = { ...grade, ...patch };
    updateClip(index, { grade: g.brightness || g.contrast || g.saturation || g.warmth || g.hue ? g : undefined });
  };
  const fx: Fx = clip.fx ?? NO_FX;
  const setFx = (patch: Partial<Fx>) => {
    const f = { ...fx, ...patch };
    updateClip(index, { fx: isFx(f) ? f : undefined });
  };
  const afx: Afx = clip.afx ?? NO_AFX;
  const setAfx = (patch: Partial<Afx>) => {
    const a = { ...afx, ...patch };
    updateClip(index, { afx: isAfx(a) ? a : undefined });
  };
  /** sliders of the Audio tab: while one is held the picked strips are played on their own, looped, with every value as it is */
  const heard = () => (targets().length > 1 ? targets() : [index]).map((i) => getState().project.clips[i]?.id).filter((id): id is string => !!id);
  const audition = (on: boolean) => (on ? engine.audition(heard()) : engine.stopAudition());
  useEffect(() => () => engine.stopAudition(), [tab]);
  const afxRow = (label: string, key: keyof Afx) =>
    row(
      label,
      `${Math.round(afx[key] * 100)}`,
      () => setAfx({ [key]: 0 }),
      <Slider label={label} value={Math.round(afx[key] * 1000) / 10} min={0} max={100} step={1} fineStep={0.5} valueText={`${Math.round(afx[key] * 100)}`} toast={(v) => `${Math.round(v * 10) / 10}`} onChange={(v) => setAfx({ [key]: Math.round(v * 10) / 1000 })} onHold={audition} />,
      key,
      afx[key] !== 0,
    );
  const srcT = srcTime(clip, playhead);
  const eps = sameKey(clip, fps);
  /** the diamond at the end of a slider row: hollow, yellow when the yellow line sits on a key of this value; tapping adds or removes that key */
  const kfButton = (name: KeyName, fallback: string) => {
    if (picks > 0) return <span class="dval num">{fallback}</span>;
    const on = hasKeyAt(clip.keys?.p?.[name], srcT, eps);
    return (
      <button class={`kfb ${on ? 'on' : ''}`} aria-pressed={on} aria-label={`${on ? 'Remove' : 'Add'} a keyframe for ${KEY_LABEL[name]}`} onClick={() => (engine.pause(), toggleValue(index, name))}>
        <DiamondIcon size={22} on={on} />
      </button>
    );
  };
  const fxRow = (label: string, key: keyof Fx, signed = false) =>
    row(
      label,
      `${Math.round(fx[key] * 100)}`,
      () => setFx({ [key]: 0 }),
      <Slider label={label} value={Math.round(fx[key] * 1000) / 10} min={signed ? -100 : 0} max={100} step={1} fineStep={0.5} valueText={`${Math.round(fx[key] * 100)}`} toast={(v) => `${Math.round(v * 10) / 10}`} onChange={(v) => setFx({ [key]: Math.round(v * 10) / 1000 })} />,
      key,
      fx[key] !== 0,
    );
  const opacity = Math.round((clip.opacity ?? 1) * 100);
  const textColor = media.textColor ?? '#ffffff';
  const outlineColor = media.textOutline ?? autoOutline(textColor);
  const outlineWidth = ow ?? media.textWidth ?? 14;

  const row = (label: string, value: string, reset: () => void, slider: preact.JSX.Element, key?: KeyName, changed = false) => (
    <div class="drow">
      <ResetLabel label={label} onReset={reset} changed={changed} />
      {slider}
      {key ? kfButton(key, value) : <span class="dval num">{value}</span>}
    </div>
  );
  const gradeRow = (label: string, key: keyof Grade) => {
    const v = Math.round((grade[key] ?? 0) * 1000) / 10;
    const deg = key === 'hue';
    return row(
      label,
      `${v}`,
      () => setGrade({ [key]: 0 }),
      <Slider label={label} value={v} min={-100} max={100} step={1} fineStep={0.5} valueText={`${v}`} toast={(x) => (deg ? `${Math.round(x * 1.8)}°` : `${Math.round(x * 10) / 10}`)} onChange={(x) => setGrade({ [key]: Math.round(x * 10) / 1000 })} />,
      key as KeyName,
      v !== 0,
    );
  };

  const outlineRow = row('Thickness', `${outlineWidth}`, () => each((i) => void editText(i, { width: 14 })), <Slider label="Outline thickness" value={outlineWidth} min={0} max={40} step={1} fineStep={0.5} valueText={`${outlineWidth}`} toast={(v) => `${Math.round(v * 10) / 10}`} onChange={(v) => {
              const w = Math.round(v);
              const my = ++owSeq.current;
              setOw(w);
              void Promise.all(
                (targets().length > 1 ? targets() : [index]).map((i) => editText(i, { width: w }, true)),
              ).then(() => owSeq.current === my && setOw(null));
            }} />, undefined, outlineWidth !== 14);

  const lay: TextLayout = media.textLayout ?? {};
  const boxed = !!lay.box;
  const curAlign = lay.align === 'justify' ? 'justify-left' : lay.align ?? 'center';
  const setLay = (patch: TextLayoutPatch) => void editText(index, { layout: patch });
  const layNum = (k: 'size' | 'line' | 'letter', dflt: number) => lv[k] ?? lay[k] ?? dflt;
  const slideLay = (k: 'size' | 'line' | 'letter', dflt: number, v: number) => {
    const my = ++lvSeq.current;
    setLv((o) => ({ ...o, [k]: v }));
    void editText(index, { layout: { [k]: v === dflt ? null : v } }, true).then(() => lvSeq.current === my && setLv({}));
  };
  /** a text box starts as big as the words are now; words wider than the canvas get a smaller font so they wrap into a box that fits */
  const toBox = () => {
    const tb = media.textBox ?? { l: 0, t: 0, r: 0, b: 0 };
    const unit = media.textScale ?? 1;
    const size = lay.size ?? 120;
    const lineH = size * 1.25 * (lay.line ?? 1);
    const rows = (media.text ?? '').split('\n').length;
    const out = outputSize(getState().project);
    const px = baseScale(media.width, media.height, out.w, out.h) * unit * (clip?.view.zoom ?? 1); // canvas pixels per unit
    const inkW = Math.ceil((media.width / unit) * (1 - tb.l - tb.r)) + 4;
    const maxW = Math.max(120, Math.floor((out.w * 0.85) / px));
    if (inkW <= maxW) return setLay({ box: { w: Math.max(120, inkW), h: Math.max(lineH, Math.round(rows * lineH)) } });
    const hBox = Math.floor((out.h * 0.4) / px);
    const f = Math.min(1, Math.sqrt((0.7 * maxW * hBox) / (inkW * rows * lineH)));
    const nsize = Math.max(20, Math.round(size * f));
    const lh = lineH * (nsize / size);
    const wrapped = rows * Math.max(1, Math.ceil(((inkW * nsize) / size / maxW) * 1.15));
    setLay({ box: { w: maxW, h: Math.max(Math.round(lh), Math.round(wrapped * lh)) }, size: nsize });
  };
  const layRow = (label: string, k: 'size' | 'line' | 'letter', dflt: number, min: number, max: number, step: number, fmt: (v: number) => string) =>
    row(label, fmt(layNum(k, dflt)), () => slideLay(k, dflt, dflt), <Slider label={label} value={layNum(k, dflt)} min={min} max={max} step={step} fineStep={step / 4} valueText={fmt(layNum(k, dflt))} toast={fmt} onChange={(v) => slideLay(k, dflt, Math.round(v / step) * step)} />, undefined, layNum(k, dflt) !== dflt);

  return (
    <>
      <div class={`drawer ${leaving ? 'out' : ''}`} role="region" aria-label={`${tab} options`}>
        <div class={sw.cls}>
        {(tab === 'text' || tab === 'audio' || tab === 'effects' || tab === 'look') && (
          <div class="drawer-head tip">
            {tab === 'text' && <InfoTip label="the text">Type in the box. A new line makes a new row of text. In a text box the handles on the picture change the box, the Size slider changes the letters, and words that do not fit are cut off with “…”.</InfoTip>}
            {tab === 'audio' && <InfoTip label="the sound sliders">Hold a slider to hear the strip on its own, looped, with all of these settings. Tap a name to reset that slider.</InfoTip>}
            {(tab === 'effects' || tab === 'look') && <InfoTip label="the sliders">Tap a name to reset that slider.</InfoTip>}
          </div>
        )}

        {tab === 'text' && <TextField key={clip.id} index={index} value={media.text ?? ''} />}
        {tab === 'text' && (
          <section class="text-layout">
            <div class="seg" role="group" aria-label="Type">
              <button class={!boxed ? 'on' : ''} aria-pressed={!boxed} onClick={() => boxed && setLay({ box: null })}>
                Fit the text
              </button>
              <button class={boxed ? 'on' : ''} aria-pressed={boxed} onClick={() => !boxed && toBox()}>
                Text box
              </button>
            </div>
            {boxed && (
              <div class="seg icons" role="group" aria-label="Alignment">
                {ALIGNS.map(([a, label, Icon]) => (
                  <button key={a} class={curAlign === a ? 'on' : ''} aria-pressed={curAlign === a} aria-label={label} title={label} onClick={() => setLay({ align: a === 'center' ? null : a })}>
                    <Icon />
                  </button>
                ))}
              </div>
            )}
            {boxed && layRow('Size', 'size', 120, 20, 400, 1, (v) => `${Math.round(v)}`)}
            {layRow('Line', 'line', 1, 0.5, 2.5, 0.05, (v) => `${v.toFixed(2).replace(/0$/, '')}×`)}
            {layRow('Letters', 'letter', 0, -10, 60, 1, (v) => `${Math.round(v)}`)}
          </section>
        )}

        {tab === 'color' && (
          <section>
            {media.solid !== undefined ? (
              <ColorRow label="Color" value={media.solid} onPick={(c) => each((i) => void setSolidColor(i, c))} />
            ) : (
              <ColorRow label="Fill" value={textColor} onPick={(c) => each((i) => void editText(i, { color: c }))} />
            )}
          </section>
        )}

        {tab === 'appearance' && (
          <section class="font-pick">
            <div class="chips center" role="group" aria-label="Font">
              {TEXT_FONTS.map((f) => (
                <button key={f.key} class={`chip ${f.key === (media.textFont ?? 'sans') ? 'on' : ''}`} style={{ fontFamily: f.css, fontWeight: f.weight }} aria-pressed={f.key === (media.textFont ?? 'sans')} onClick={() => each((i) => void editText(i, { font: f.key }))}>
                  {f.name}
                </button>
              ))}
            </div>
          </section>
        )}

        {tab === 'appearance' && (
          <section>
            <div class="color-pair">
              <ColorRow title="Fill" label="Fill color" value={textColor} onPick={(c) => each((i) => void editText(i, { color: c }))} />
              <ColorRow title="Outline" label="Outline color" value={outlineColor} onPick={(c) => each((i) => void editText(i, { outline: c }))} />
            </div>
            {outlineRow}
          </section>
        )}

        {tab === 'outline' && (
          <section>
            {outlineRow}
            <ColorRow label="Outline color" value={outlineColor} onPick={(c) => each((i) => void editText(i, { outline: c }))} />
          </section>
        )}

        {tab === 'speed' && (
          <section>
            {row('Speed', `${clip.speed.toFixed(2).replace(/0$/, '')}×`, () => setSpeed(index, 1), <Slider label="Speed" value={clip.speed} min={MIN_SPEED} max={MAX_SPEED} log step={0.05} fineStep={0.01} valueText={`${clip.speed} times`} onChange={(v) => setSpeed(index, v)} />, undefined, clip.speed !== 1)}
            {media.hasAudio && (
              <div class="seg" role="group" aria-label="Pitch">
                <button class={clip.keepPitch ? 'on' : ''} aria-pressed={clip.keepPitch} onClick={() => updateClip(index, { keepPitch: true })}>
                  Keep pitch
                </button>
                <button class={!clip.keepPitch ? 'on' : ''} aria-pressed={!clip.keepPitch} onClick={() => updateClip(index, { keepPitch: false })}>
                  Follow speed
                </button>
              </div>
            )}
          </section>
        )}

        {tab === 'replace' && <ReplacePanel />}

        {tab === 'audio' && (
          <section>
            {row('Volume', `${pct}%`, () => setVol(100), <Slider label="Volume" value={Math.round(clip.volume * 1000) / 10} min={0} max={400} step={1} fineStep={0.5} valueText={pct === 0 ? 'muted' : `${pct} percent`} toast={(v) => (v <= 0 ? 'Muted' : `${Math.round(v * 10) / 10}%`)} onChange={setVol} onHold={audition} />, 'volume', pct !== 100)}
            {afxRow('Reverb', 'reverb')}
            {afxRow('Echo', 'echo')}
            {afxRow('Distortion', 'distortion')}
            {afxRow('Muffle', 'muffle')}
          </section>
        )}

        {tab === 'effects' && (
          <section>
            {fxRow('Vignette', 'vignette', true)}
            {fxRow('Sharpness', 'sharpness', true)}
            {fxRow('Pixelate', 'pixelate')}
            {fxRow('Emboss', 'emboss', true)}
            {fxRow('Color split', 'chroma', true)}
            {fxRow('Deepfry', 'deepfry')}
          </section>
        )}

        {tab === 'tools' && <ToolsPanel clip={clip} index={index} media={media} row={row} each={each} />}

        {tab === 'look' && (
          <section>
            {row('Opacity', `${opacity}%`, () => updateClip(index, { opacity: undefined }), <Slider label="Opacity" value={Math.round((clip.opacity ?? 1) * 1000) / 10} min={0} max={100} step={1} fineStep={0.5} valueText={`${opacity} percent`} toast={(v) => `${Math.round(v * 10) / 10}%`} onChange={(v) => updateClip(index, { opacity: v >= 99.95 ? undefined : Math.max(0, v) / 100 })} />, 'opacity', opacity !== 100)}
            {gradeRow('Brightness', 'brightness')}
            {gradeRow('Contrast', 'contrast')}
            {gradeRow('Saturation', 'saturation')}
            {gradeRow('Warmth', 'warmth')}
            {gradeRow('Hue', 'hue')}
          </section>
        )}
        </div>
      </div>
    </>
  );
}
