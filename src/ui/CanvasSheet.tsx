import { useEffect, useState } from 'preact/hooks';
import { nearestAspect, outputSize } from '../geometry.ts';
import { discardProject, optimizeWithFeedback, setSettings, toast, useStore } from '../store.ts';
import type { AspectChoice } from '../types.ts';
import { ColorRow } from './Drawer.tsx';
import { Plain } from './Fold.tsx';
import { ArrowLeftRight, RectHorizontal, RectVertical } from './icons.tsx';
import { Sheet } from './Sheet.tsx';

export const ASPECT_LABEL: Record<AspectChoice, string> = { '9:16': '9:16', '4:5': '4:5', '1:1': '1:1', '5:4': '5:4', '16:9': '16:9', '9:21': '9:21', '3:4': '3:4', '21:9': '21:9', '4:3': '4:3' };
/** the five shapes of each way up (the square is in both); turning the canvas swaps every one for its mirror */
const PORTRAIT: AspectChoice[] = ['9:16', '4:5', '1:1', '9:21', '3:4'];
const LANDSCAPE: AspectChoice[] = ['16:9', '5:4', '1:1', '21:9', '4:3'];
const MIRROR: Record<AspectChoice, AspectChoice> = { '9:16': '16:9', '16:9': '9:16', '4:5': '5:4', '5:4': '4:5', '1:1': '1:1', '9:21': '21:9', '21:9': '9:21', '3:4': '4:3', '4:3': '3:4' };
const SIZES = [360, 480, 720, 1080] as const;
const MIN_SIDE = 16;
const MAX_SIDE = 4096;
const clampSide = (n: number) => Math.min(MAX_SIDE, Math.max(MIN_SIDE, Math.round(n / 2) * 2));

/** The shape and size of the exported picture, and the color behind it. */
export function CanvasSheet({ onClose }: { onClose: () => void }) {
  const project = useStore((s) => s.project);
  const picked = useStore((s) => {
    const c = s.project.clips[s.selected];
    const m = c && s.project.media[c.mediaId];
    if (!c || !m) return null;
    // what is left of the picture after the crop (a strip cropped to a quarter gives the size of that quarter)
    const cw = Math.max(2, Math.round(m.width * Math.max(0.01, 1 - (c.crop?.l ?? 0) - (c.crop?.r ?? 0))));
    const ch = Math.max(2, Math.round(m.height * Math.max(0.01, 1 - (c.crop?.t ?? 0) - (c.crop?.b ?? 0))));
    const turned = Math.round(c.view.rot / 90) % 2 !== 0;
    return turned ? { w: ch, h: cw } : { w: cw, h: ch };
  });
  const hasProject = useStore((s) => s.project.clips.length > 0);
  const [confirm, setConfirm] = useState(false);
  const { aspect, resolution, custom, background } = project.settings;
  const size = outputSize(project);
  const [w, setW] = useState(String(size.w));
  const [h, setH] = useState(String(size.h));
  useEffect(() => {
    setW(String(size.w));
    setH(String(size.h));
  }, [size.w, size.h]);
  // which way up the canvas is; a square keeps what it had
  const [portrait, setPortrait] = useState(size.h >= size.w);
  useEffect(() => {
    if (size.w !== size.h) setPortrait(size.h > size.w);
  }, [size.w, size.h]);
  const apply = (nw: number, nh: number) => {
    if (!(nw > 0) || !(nh > 0)) return;
    const cw = clampSide(nw);
    const ch = clampSide(nh);
    setSettings({ custom: { w: cw, h: ch }, aspect: nearestAspect(cw, ch) });
  };
  const turn = (toPortrait: boolean) => {
    if (toPortrait === portrait) return;
    setPortrait(toPortrait);
    if (custom) apply(size.h, size.w);
    else setSettings({ aspect: MIRROR[aspect], custom: null });
  };
  return (
    <Sheet title="Project" onClose={onClose}>
      <Plain title="Ratio">
        <div class="chips" role="group" aria-label="Canvas shape">
          {(portrait ? PORTRAIT : LANDSCAPE).map((a) => (
            <button key={a} class={`chip num ${!custom && aspect === a ? 'on' : ''}`} aria-pressed={!custom && aspect === a} onClick={() => setSettings({ aspect: a, custom: null })}>
              {ASPECT_LABEL[a]}
            </button>
          ))}
        </div>
      </Plain>
      <Plain title="Size (short side)">
        <div class="chips" role="group" aria-label="Canvas size">
          {SIZES.map((r) => (
            <button key={r} class={`chip num ${!custom && resolution === r ? 'on' : ''}`} aria-pressed={!custom && resolution === r} onClick={() => setSettings({ resolution: r, custom: null, ...(custom ? { aspect: nearestAspect(custom.w, custom.h) } : {}) })}>
              {r}p
            </button>
          ))}
        </div>
      </Plain>
      <div class="two-col">
        <Plain title="Exact size" hint={`Now ${size.w}×${size.h}. Sides go from ${MIN_SIDE} to ${MAX_SIDE} pixels. Both are made even (123 becomes 124): video colour is stored for every 2×2 pixels, so an odd side cannot be encoded. A big canvas may not encode on every device.`}>
          <div class="size-row">
            <input class="size-in num" inputMode="numeric" aria-label="Width in pixels" value={w} onInput={(e) => setW((e.currentTarget as HTMLInputElement).value.replace(/\D/g, ''))} onBlur={() => apply(Number(w), Number(h))} onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()} />
            <button class="chip icon-chip" aria-label="Swap width and height" title="Swap width and height" onClick={() => apply(Number(h), Number(w))}>
              <ArrowLeftRight size={18} />
            </button>
            <input class="size-in num" inputMode="numeric" aria-label="Height in pixels" value={h} onInput={(e) => setH((e.currentTarget as HTMLInputElement).value.replace(/\D/g, ''))} onBlur={() => apply(Number(w), Number(h))} onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()} />
          </div>
        </Plain>
        <Plain title="Orientation">
          <div class="seg icons" role="group" aria-label="Orientation">
            <button class={portrait ? 'on' : ''} aria-pressed={portrait} aria-label="Vertical" title="Vertical" onClick={() => turn(true)}>
              <RectVertical />
            </button>
            <button class={!portrait ? 'on' : ''} aria-pressed={!portrait} aria-label="Horizontal" title="Horizontal" onClick={() => turn(false)}>
              <RectHorizontal />
            </button>
          </div>
        </Plain>
      </div>
      <div class="chips">
        <button class="chip" disabled={!picked} onClick={() => picked && (apply(picked.w, picked.h), toast(`Canvas ${clampSide(picked.w)}×${clampSide(picked.h)}`))}>
          From the selected strip{picked ? ` (${picked.w}×${picked.h})` : ''}
        </button>
      </div>
      <Plain title="Timeline" hint="Simplify moves strips to the lowest free lane they fit in.">
        <div class="chips">
          <button class="chip" onClick={() => optimizeWithFeedback()}>
            Simplify timeline
          </button>
        </div>
      </Plain>
      <Plain title="Background color">
        <ColorRow label="Background color" value={background} onPick={(c) => setSettings({ background: c })} />
      </Plain>
      <Plain title="Delete">
        {!confirm ? (
          <button class="btn danger" disabled={!hasProject} onClick={() => setConfirm(true)}>
            Delete project
          </button>
        ) : (
          <>
            <p class="warn">This deletes every strip and the original videos stored on this device. It cannot be undone. Are you sure?</p>
            <div class="row">
              <button
                class="btn danger"
                onClick={async () => {
                  await discardProject();
                  onClose();
                }}
              >
                Yes, delete project
              </button>
              <button class="btn" onClick={() => setConfirm(false)}>
                Keep it
              </button>
            </div>
          </>
        )}
      </Plain>
    </Sheet>
  );
}
