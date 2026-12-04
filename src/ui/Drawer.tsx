import { useEffect, useRef, useState } from 'preact/hooks';
import { NO_AFX, isAfx } from '../audiofx.ts';
import { NO_FX, NO_GRADE, isFx } from '../layers.ts';
import { clipAt, editText, selectionHere, set, setSolidColor, setSpeed, targets, toggleValue, updateClip, useStore, type Tool } from '../store.ts';
import { TEXT_FONTS, autoOutline } from '../text.ts';
import { MAX_SPEED, MIN_SPEED, clipDuration, fmtTime } from '../timeline.ts';
import type { Afx, Fx, Grade, MediaInfo } from '../types.ts';
import { engine } from '../engine.ts';
import { KEY_LABEL, hasKeyAt, sameKey, srcTime } from '../keys.ts';
import type { KeyName } from '../types.ts';
import { LevelBar } from './LevelBar.tsx';
import { micLevel } from '../recorder.ts';
import { ReplacePanel } from './ImportSheet.tsx';
import { MicIcon, SpeakerIcon, ReplaceIcon, ImportIcon, Download, Effects, Gear, Help, Look, Mute, Sound, Speed, PaintBucket, TextIcon, OutlineIcon, DiamondIcon, SquarePlus } from './icons.tsx';
import { Slider } from './Slider.tsx';
import { useSwap } from './swap.ts';

const SPEEDS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4];

/** the loudness each clip had before it was muted, so tapping the speaker brings it back */
const before = new Map<string, number>();

interface TabDef {
  key: Tool;
  name: string;
  icon: () => preact.JSX.Element;
}
const TABS: TabDef[] = [
  { key: 'replace', name: 'Replace', icon: () => <ReplaceIcon /> },
  { key: 'font', name: 'Font', icon: TextIcon },
  { key: 'color', name: 'Color', icon: () => <PaintBucket /> },
  { key: 'outline', name: 'Outline', icon: OutlineIcon },
  { key: 'speed', name: 'Speed', icon: Speed },
  { key: 'look', name: 'Look', icon: Look },
  { key: 'effects', name: 'Effects', icon: Effects },
];

/** which tabs make sense for a clip of this media */
export function tabsFor(m: MediaInfo | undefined): Tool[] {
  if (!m) return [];
  if (m.adjust) return ['look', 'effects'];
  return ['replace', ...tabsOf(m)];
}
function tabsOf(m: MediaInfo): Tool[] {
  if (m.text !== undefined) return ['font', 'color', 'outline', 'look', 'effects'];
  if (m.solid !== undefined) return ['color', 'look', 'effects'];
  if (m.kind === 'image') return ['look', 'effects'];
  if (m.kind === 'audio') return ['speed', 'effects'];
  return ['speed', 'look', 'effects'];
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
  const here = useStore(selectionHere);
  const handles = useStore((s) => s.handles);
  // the clip's own tabs belong to edit mode; in select mode (or when the picked strip is not under the yellow line) the tools of the project are offered
  const picked = !here || !handles ? [] : multi.length > 0 ? clips.filter((c) => multi.includes(c.id)) : clip ? [clip] : [];
  const tabs = picked.length === 0 ? [] : TABS.map((t) => t.key).filter((k) => picked.every((c) => tabsFor(mediaOf[c.mediaId]).includes(k)) && !(k === 'font' && picked.length > 1) && k !== 'replace');
  const sig = picked.length === 0 ? 'project' : tabs.join() || 'none';
  const { shown, cls } = useSwap({ project: picked.length === 0, tabs }, sig);
  const openSheet = (name: 'import' | 'help' | 'canvas' | 'settings' | 'export') => () => set({ sheet: sheet === name ? 'none' : name, drawer: null });
  // playing: nobody uses the tabs now, so the space shows how loud the sound is (and lights up red when it clips)
  if (micOn) {
    return (
      <nav class={`tabbar meter ${cls}`} aria-label="Microphone level">
        <MicIcon size={20} />
        <LevelBar read={micLevel} label="Microphone level" />
      </nav>
    );
  }
  if (playing) {
    return (
      <nav class={`tabbar meter ${cls}`} aria-label="Sound level">
        <SpeakerIcon size={20} />
        <LevelBar read={() => engine.level()} label="Sound level" />
      </nav>
    );
  }
  if (shown.project) {
    // nothing selected: the tools of the whole project (they rise over the timeline like any other tool)
    const items: { name: 'import' | 'help' | 'canvas' | 'settings' | 'export'; label: string; icon: preact.JSX.Element }[] = [
      { name: 'import', label: 'Add', icon: <SquarePlus /> },
      { name: 'canvas', label: 'Canvas', icon: <i class={`canvas-ico ${aspect === '1:1' ? 'sq' : aspect === '16:9' || aspect === '5:4' ? 'wide' : ''}`} aria-hidden="true" /> },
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
function ResetLabel({ label, onReset }: { label: string; onReset: () => void }) {
  return (
    <span class="dlabel" role="button" tabIndex={-1} onClick={onReset}>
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
    timer.current = window.setTimeout(() => onPick(c), 120);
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

/** The panel of the open tab. It sits over the timeline instead of pushing the rest of the screen up. */
export function Drawer() {
  const tool = useStore((s) => s.drawer);
  const index = useStore((s) => s.selected);
  const clip = useStore((s) => clipAt(s, s.selected));
  const media = useStore((s) => (s.project.clips[s.selected] ? s.project.media[s.project.clips[s.selected]!.mediaId] : undefined));
  const playhead = useStore((s) => s.playhead);
  const fps = useStore((s) => s.project.settings.fps);
  const placed = useStore(selectionHere);
  const editing = useStore((s) => s.handles);
  const here = placed && editing;
  const picks = useStore((s) => s.multi.length);
  const close = () => set({ drawer: null });
  // the outline slider follows the finger at once; the picture catches up and may lag behind, but the thumb never replays old positions
  const [ow, setOw] = useState<number | null>(null);
  const owSeq = useRef(0);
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
  const sw = useSwap(shown, shown ?? '');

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
  const audible = media.kind === 'audio' || (media.kind !== 'image' && !!media.hasAudio && media.text === undefined && media.solid === undefined && !media.adjust);
  const seeing = media.kind !== 'audio';
  const setVol = (v: number) => updateClip(index, { volume: Math.min(4, Math.max(0, v / 100)) });
  const toggleMute = () => {
    if (clip.volume > 0) {
      before.set(clip.id, clip.volume);
      updateClip(index, { volume: 0 });
    } else updateClip(index, { volume: before.get(clip.id) ?? 1 });
  };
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
  const afxRow = (label: string, key: keyof Afx) =>
    row(
      label,
      `${Math.round(afx[key] * 100)}`,
      () => setAfx({ [key]: 0 }),
      <Slider label={label} value={Math.round(afx[key] * 1000) / 10} min={0} max={100} step={1} fineStep={0.5} snaps={[0]} snapPx={12} valueText={`${Math.round(afx[key] * 100)}`} toast={(v) => `${Math.round(v * 10) / 10}`} onChange={(v) => setAfx({ [key]: Math.round(v * 10) / 1000 })} />,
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
      <Slider label={label} value={Math.round(fx[key] * 1000) / 10} min={signed ? -100 : 0} max={100} step={1} fineStep={0.5} snaps={[0]} snapPx={12} valueText={`${Math.round(fx[key] * 100)}`} toast={(v) => `${Math.round(v * 10) / 10}`} onChange={(v) => setFx({ [key]: Math.round(v * 10) / 1000 })} />,
      key,
    );
  const opacity = Math.round((clip.opacity ?? 1) * 100);
  const textColor = media.textColor ?? '#ffffff';
  const outlineColor = media.textOutline ?? autoOutline(textColor);
  const outlineWidth = ow ?? media.textWidth ?? 14;

  const row = (label: string, value: string, reset: () => void, slider: preact.JSX.Element, key?: KeyName) => (
    <div class="drow">
      <ResetLabel label={label} onReset={reset} />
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
      <Slider label={label} value={v} min={-100} max={100} step={1} fineStep={0.5} snaps={[0]} snapPx={12} valueText={`${v}`} toast={(x) => (deg ? `${Math.round(x * 1.8)}°` : `${Math.round(x * 10) / 10}`)} onChange={(x) => setGrade({ [key]: Math.round(x * 10) / 1000 })} />,
      key as KeyName,
    );
  };

  return (
    <>
      <div class={`drawer ${leaving ? 'out' : ''}`} role="region" aria-label={`${tab} options`}>
        <div class={sw.cls}>
        <div class="drawer-head">
          <strong>{media.text ? `“${media.name}”` : media.name || 'Clip'}</strong>
          <button class="x-close" onClick={() => set({ drawer: null })} aria-label="Close">
            ×
          </button>
        </div>

        {tab === 'font' && (
          <section>
            <div class="chips center" role="group" aria-label="Font">
              {TEXT_FONTS.map((f) => (
                <button key={f.key} class={`chip ${f.key === (media.textFont ?? 'sans') ? 'on' : ''}`} style={{ fontFamily: f.css, fontWeight: f.weight }} aria-pressed={f.key === (media.textFont ?? 'sans')} onClick={() => each((i) => void editText(i, { font: f.key }))}>
                  {f.name}
                </button>
              ))}
            </div>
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

        {tab === 'outline' && (
          <section>
            {row('Thickness', `${outlineWidth}`, () => each((i) => void editText(i, { width: 14 })), <Slider label="Outline thickness" value={outlineWidth} min={0} max={40} step={1} fineStep={0.5} snaps={[0, 14]} snapPx={10} valueText={`${outlineWidth}`} toast={(v) => `${Math.round(v * 10) / 10}`} onChange={(v) => {
              const w = Math.round(v);
              const my = ++owSeq.current;
              setOw(w);
              void Promise.all(
                (targets().length > 1 ? targets() : [index]).map((i) => editText(i, { width: w })),
              ).then(() => owSeq.current === my && setOw(null));
            }} />)}
            <ColorRow label="Outline color" value={outlineColor} onPick={(c) => each((i) => void editText(i, { outline: c }))} />
          </section>
        )}

        {tab === 'speed' && (
          <section>
            {row('Speed', `${clip.speed.toFixed(2).replace(/0$/, '')}×`, () => setSpeed(index, 1), <Slider label="Speed" value={clip.speed} min={MIN_SPEED} max={MAX_SPEED} log snaps={SPEEDS} snapPx={12} step={0.05} fineStep={0.01} valueText={`${clip.speed} times`} onChange={(v) => setSpeed(index, v)} />)}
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

        {tab === 'effects' && (
          <section>
            {audible && (
              <>
                {seeing && <h4 class="dsub">Sound</h4>}
                <div class="drow">
                  <span class="vlabel">
                    <button class={`speaker ${pct === 0 ? 'muted' : ''}`} onClick={toggleMute} aria-label={pct === 0 ? 'Unmute' : 'Mute'} aria-pressed={pct === 0}>
                      {pct === 0 ? <Mute /> : <Sound />}
                    </button>
                    <ResetLabel label="Volume" onReset={() => setVol(100)} />
                  </span>
                  <Slider label="Volume" value={Math.round(clip.volume * 1000) / 10} min={0} max={400} step={1} fineStep={0.5} snaps={[0, 100, 200, 300, 400]} snapPx={14} valueText={pct === 0 ? 'muted' : `${pct} percent`} toast={(v) => (v <= 0 ? 'Muted' : `${Math.round(v * 10) / 10}%`)} onChange={setVol} />
                  {kfButton('volume', pct === 0 ? 'Muted' : `${pct}%`)}
                </div>
                {afxRow('Reverb', 'reverb')}
                {afxRow('Echo', 'echo')}
                {afxRow('Distortion', 'distortion')}
                {afxRow('Muffle', 'muffle')}
              </>
            )}
            {seeing && (
              <>
                {audible && <h4 class="dsub">Picture</h4>}
                {fxRow('Vignette', 'vignette', true)}
                {fxRow('Sharpness', 'sharpness', true)}
                {fxRow('Pixelate', 'pixelate')}
                {fxRow('Emboss', 'emboss', true)}
                {fxRow('Color split', 'chroma', true)}
                {fxRow('Deepfry', 'deepfry')}
              </>
            )}
            <p class="hint">Tap a name to reset that slider.</p>
          </section>
        )}

        {tab === 'look' && (
          <section>
            {row('Opacity', `${opacity}%`, () => updateClip(index, { opacity: undefined }), <Slider label="Opacity" value={Math.round((clip.opacity ?? 1) * 1000) / 10} min={0} max={100} step={1} fineStep={0.5} snaps={[100]} snapPx={14} valueText={`${opacity} percent`} toast={(v) => `${Math.round(v * 10) / 10}%`} onChange={(v) => updateClip(index, { opacity: v >= 99.95 ? undefined : Math.max(0, v) / 100 })} />, 'opacity')}
            {gradeRow('Brightness', 'brightness')}
            {gradeRow('Contrast', 'contrast')}
            {gradeRow('Saturation', 'saturation')}
            {gradeRow('Warmth', 'warmth')}
            {gradeRow('Hue', 'hue')}
            <p class="hint">Tap a name to reset that slider.</p>
          </section>
        )}
        </div>
      </div>
    </>
  );
}
