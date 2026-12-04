import { createPortal } from 'preact/compat';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { dragCtl, endDrop } from '../dropAim.ts';
import { engine } from '../engine.ts';
import { isAudioFile, isImageFile } from '../media.ts';
import { addAdjustment, addSolid, addTextClip, claimPrepared, discardPrepared, getState, importFiles, pasteClipboard, prepareFiles, set, toast, useStore } from '../store.ts';
import { knownDuration, playTake } from '../recorder.ts';
import { say } from '../hud.ts';
import { ImageIcon, MicIcon, PaletteIcon, PasteIcon, SlidersIcon, TypeIcon } from './icons.tsx';
import { PickLabel } from './Picker.tsx';
import { Sheet } from './Sheet.tsx';

/**
 * The Import tab. Five ways to get something in. Pictures, videos and sounds (from the files, the clipboard or the microphone) wait here
 * as a card with their thumbnails: the card is dragged onto the timeline or the preview, and lands exactly like files dragged in from outside,
 * except that here the number of items is known while the finger is still moving.
 */
export function ImportSheet({ onClose }: { onClose: () => void }) {
  const tray = useStore((s) => s.tray);
  return (
    <Sheet title="Add" onClose={onClose}>
      {tray.length > 0 ? <Tray files={tray} /> : <Choices onDone={onClose} />}
    </Sheet>
  );
}

function Choices({ onDone }: { onDone: () => void }) {
  const go = (f: () => void) => () => {
    engine.pause();
    f();
  };
  return (
    <div class="import-choices" role="menu">
      <PickLabel class="import-item" label="Pictures, videos and sound from this device" mode="tray">
        <ImageIcon size={22} />
        <span>Media</span>
      </PickLabel>
      <button class="import-item" role="menuitem" onClick={go(() => void addTextClip('time'))}>
        <TypeIcon size={22} />
        <span>Text</span>
      </button>
      <button class="import-item" role="menuitem" onClick={go(() => void addSolid('#2f6fed', 'time'))}>
        <PaletteIcon size={22} />
        <span>Color</span>
      </button>
      <button class="import-item" role="menuitem" onClick={go(() => void addAdjustment())}>
        <SlidersIcon size={22} />
        <span>Adjustment</span>
      </button>
      <button class="import-item" role="menuitem" onClick={go(() => void pasteClipboard('time', true))}>
        <PasteIcon size={22} />
        <span>Clipboard</span>
      </button>
      <button class="import-item" role="menuitem" onClick={() => (onDone(), set({ micOn: true }), say('Recording'), void playTake())}>
        <MicIcon size={22} />
        <span>Record audio</span>
      </button>
    </div>
  );
}

function Thumb({ file, url }: { file: File; url: string }) {
  if (isAudioFile(file)) return <div class="tray-thumb sound"><MicIcon size={34} /></div>;
  if (isImageFile(file)) return <img class="tray-thumb" src={url} alt="" draggable={false} />;
  return <video class="tray-thumb" src={`${url}#t=0.1`} muted playsInline preload="metadata" />;
}

/** a little different turn and shift for every item, the same every time: a tidy pile like the one iOS shows while items are carried */
const PILE = [
  { r: 0, x: 0, y: 0 },
  { r: -7, x: -10, y: 4 },
  { r: 6, x: 11, y: -2 },
  { r: -13, x: -4, y: 9 },
  { r: 11, x: 6, y: 8 },
];

/** lengths in seconds of the items (what the outlines show while the card is carried) */
function useDurations(files: File[], urls: string[]): number[] {
  const [durs, setDurs] = useState<number[]>(() => files.map((f) => knownDuration.get(f) ?? (isImageFile(f) ? getState().prefs.imageSeconds : 3)));
  useEffect(() => {
    let live = true;
    files.forEach((f, i) => {
      if (isImageFile(f) || knownDuration.has(f)) return;
      const el = document.createElement(isAudioFile(f) ? 'audio' : 'video');
      el.preload = 'metadata';
      el.src = urls[i]!;
      el.onloadedmetadata = () => {
        if (live && Number.isFinite(el.duration) && el.duration > 0) setDurs((d) => d.map((v, k) => (k === i ? el.duration : v)));
        el.removeAttribute('src');
        el.load();
      };
    });
    return () => void (live = false);
  }, [files]);
  return durs;
}

function Tray({ files }: { files: File[] }) {
  const urls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  const kinds = useMemo(() => files.map((f) => isAudioFile(f)), [files]);
  const durs = useDurations(files, urls);
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const st = useRef<{ id: number; x: number; y: number; on: boolean } | null>(null);
  const shown = files.slice(0, 5);
  // the files are read now, while the person decides where they go: videos already get their preview copies
  useEffect(() => {
    void prepareFiles(files);
    return () => discardPrepared(files);
  }, [files]);

  // the panel steps aside while the card is carried, so the whole timeline and the preview can be seen
  // (it comes back a moment after the drop, not at once: the drop closes the tab, and that must not be seen as a panel sliding out)
  useEffect(() => {
    const cl = document.documentElement.classList;
    set({ carrying: drag ? 'tray' : false });
    if (drag) return void cl.add('tray-drag');
    const id = window.setTimeout(() => cl.remove('tray-drag'), 450);
    return () => clearTimeout(id);
  }, [!!drag]);
  useEffect(
    () => () => {
      set({ carrying: false });
      window.setTimeout(() => document.documentElement.classList.remove('tray-drag'), 600); // the closing panel must not be seen coming back
    },
    [],
  );
  const down = (e: PointerEvent) => {
    st.current = { id: e.pointerId, x: e.clientX, y: e.clientY, on: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  /** the card is let go: dropped where the finger is. Also used when a second finger touches (it drops the card at once, so nothing can be left hanging) and when the system takes the touch away */
  const finish = (commit: boolean) => {
    const d = st.current;
    if (!d) return;
    st.current = null;
    stopWin.current?.();
    setDrag(null);
    if (!d.on) return;
    const r = dragCtl.cur?.end();
    if (!r || !commit) return endDrop();
    if (r.lane && r.target) {
      claimPrepared(files);
      set({ tray: [], sheet: 'none' });
      void importFiles(files, 'time', { track: r.target.track, at: r.target.at }).finally(endDrop);
    } else if (r.stage) {
      endDrop();
      claimPrepared(files);
      set({ tray: [], sheet: 'none' });
      void importFiles(files, 'playhead');
    } else {
      endDrop();
      toast('Let go over the timeline or the preview.');
    }
  };
  const stopWin = useRef<(() => void) | null>(null);
  /** while the card is carried the window itself watches the touch: a lost lift-off, a system cancel or a second finger all end the drag */
  const watch = (id: number) => {
    stopWin.current?.();
    const up = (e: PointerEvent) => e.pointerId === id && finish(e.type === 'pointerup');
    const down = (e: PointerEvent) => {
      if (e.pointerId === id) return;
      e.preventDefault();
      e.stopPropagation();
      finish(true);
    };
    const tstart = (e: TouchEvent) => {
      if (e.touches.length < 2) return;
      e.preventDefault();
      finish(true);
    };
    const tend = (e: TouchEvent) => e.touches.length === 0 && finish(true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('touchstart', tstart, { capture: true, passive: false });
    window.addEventListener('touchend', tend, true);
    window.addEventListener('touchcancel', tend, true);
    stopWin.current = () => {
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('touchstart', tstart, true);
      window.removeEventListener('touchend', tend, true);
      window.removeEventListener('touchcancel', tend, true);
      stopWin.current = null;
    };
  };
  useEffect(() => () => stopWin.current?.(), []);
  const move = (e: PointerEvent) => {
    const d = st.current;
    if (!d || d.id !== e.pointerId) return;
    if (!d.on && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 8) return;
    if (!d.on) watch(d.id);
    d.on = true;
    e.preventDefault();
    setDrag({ x: e.clientX, y: e.clientY });
    dragCtl.cur?.move(e.clientX, e.clientY, kinds, durs);
  };
  const up = (e: PointerEvent) => {
    const d = st.current;
    if (!d || d.id !== e.pointerId) return;
    finish(e.type === 'pointerup');
  };
  return (
    <div class="tray">
      <div
        class={`tray-card ${drag ? 'dragging' : ''}`}
        role="group"
        aria-label={`${files.length} ${files.length === 1 ? 'item' : 'items'} ready to be dragged`}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onContextMenu={(e) => e.preventDefault()}
      >
        {shown
          .map((f, i) => (
            <div key={i} class="tray-pile" style={{ transform: `translate(${PILE[i]!.x}px, ${PILE[i]!.y}px) rotate(${PILE[i]!.r}deg)`, zIndex: 10 - i }}>
              <Thumb file={f} url={urls[i]!} />
            </div>
          ))}
        <span class="tray-count num">{files.length}</span>
      </div>
      <p class="tray-hint">Drag the pile onto the timeline or the preview.</p>
      <button class="cta ghost" onClick={() => set({ tray: [] })}>
        Choose something else
      </button>
      {drag &&
        createPortal(
          <>
            <div class="finger-wall" onContextMenu={(e) => e.preventDefault()} />
            <div class="tray-flying" style={{ left: `${drag.x}px`, top: `${drag.y}px` }}>
              <Thumb file={files[0]!} url={urls[0]!} />
              {files.length > 1 && <span class="tray-count num">{files.length}</span>}
            </div>
          </>,
          document.body,
        )}
    </div>
  );
}

/** The Replace tab of a picked strip: the same five ways in, but the first thing chosen takes the place of the strip (its look, effects, volume, position, crop and speed are kept where they still apply) */
export function ReplacePanel() {
  const go = (f: () => void) => () => {
    engine.pause();
    f();
  };
  return (
    <div class="import-choices" role="menu">
      <PickLabel class="import-item" label="Replace with a picture, video or sound from this device" mode="replace">
        <ImageIcon size={22} />
        <span>Media</span>
      </PickLabel>
      <button class="import-item" role="menuitem" onClick={go(() => void addTextClip('replace'))}>
        <TypeIcon size={22} />
        <span>Text</span>
      </button>
      <button class="import-item" role="menuitem" onClick={go(() => void addSolid('#2f6fed', 'replace'))}>
        <PaletteIcon size={22} />
        <span>Color</span>
      </button>
      <button class="import-item" role="menuitem" onClick={go(() => void pasteClipboard('replace'))}>
        <PasteIcon size={22} />
        <span>Clipboard</span>
      </button>
    </div>
  );
}
