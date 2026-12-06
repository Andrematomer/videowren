import { useEffect, useState } from 'preact/hooks';
import { nearestAspect, outputSize } from '../geometry.ts';
import { optimizeWithFeedback, set, setPrefs, setSettings, toast, useStore } from '../store.ts';
import { engine } from '../engine.ts';
import type { AspectChoice } from '../types.ts';
import { ColorRow } from './Drawer.tsx';
import { Plain } from './Fold.tsx';
import { Sheet } from './Sheet.tsx';

export const ASPECT_LABEL: Record<AspectChoice, string> = { '9:16': '9:16', '4:5': '4:5', '1:1': '1:1', '5:4': '5:4', '16:9': '16:9' };
const ASPECTS: AspectChoice[] = ['9:16', '4:5', '1:1', '5:4', '16:9'];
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
    const turned = Math.round(c.view.rot / 90) % 2 !== 0;
    return turned ? { w: m.height, h: m.width } : { w: m.width, h: m.height };
  });
  const { aspect, resolution, custom, background } = project.settings;
  const layout = useStore((s) => s.prefs.layout);
  const muted = useStore((s) => s.muted);
  const size = outputSize(project);
  const [w, setW] = useState(String(size.w));
  const [h, setH] = useState(String(size.h));
  useEffect(() => {
    setW(String(size.w));
    setH(String(size.h));
  }, [size.w, size.h]);
  const apply = (nw: number, nh: number) => {
    if (!(nw > 0) || !(nh > 0)) return;
    const cw = clampSide(nw);
    const ch = clampSide(nh);
    setSettings({ custom: { w: cw, h: ch }, aspect: nearestAspect(cw, ch) });
  };
  return (
    <Sheet title="Project" onClose={onClose}>
      <Plain title="Ratio">
        <div class="chips" role="group" aria-label="Canvas shape">
          {ASPECTS.map((a) => (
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
      <Plain title="Exact size">
        <div class="size-row">
          <input class="size-in num" inputMode="numeric" aria-label="Width in pixels" value={w} onInput={(e) => setW((e.currentTarget as HTMLInputElement).value.replace(/\D/g, ''))} onBlur={() => apply(Number(w), Number(h))} onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()} />
          <span aria-hidden="true">×</span>
          <input class="size-in num" inputMode="numeric" aria-label="Height in pixels" value={h} onInput={(e) => setH((e.currentTarget as HTMLInputElement).value.replace(/\D/g, ''))} onBlur={() => apply(Number(w), Number(h))} onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()} />
        </div>
        <div class="chips">
          <button class="chip" disabled={!picked} onClick={() => picked && (apply(picked.w, picked.h), toast(`Canvas ${clampSide(picked.w)}×${clampSide(picked.h)}`))}>
            From the selected strip{picked ? ` (${picked.w}×${picked.h})` : ''}
          </button>
        </div>
        <p class="hint">
          Now {size.w}×{size.h}. Sides go from {MIN_SIDE} to {MAX_SIDE} pixels and are made even. A big canvas may not encode on every device.
        </p>
      </Plain>
      <Plain title="Layout">
        <div class="chips" role="group" aria-label="Layout">
          {(['auto', 'rows', 'columns'] as const).map((l) => (
            <button key={l} class={`chip ${layout === l ? 'on' : ''}`} aria-pressed={layout === l} onClick={() => setPrefs({ layout: l })}>
              {l === 'auto' ? 'By window' : l === 'rows' ? 'Top-down' : 'Left-right'}
            </button>
          ))}
        </div>
        <p class="hint">Top-down puts the preview above the timeline, left-right puts them side by side. By window picks by the shape of the screen.</p>
      </Plain>
      <Plain title="Timeline">
        <div class="chips">
          <button class="chip" onClick={() => optimizeWithFeedback()}>
            Squeeze the timeline
          </button>
        </div>
        <p class="hint">Moves strips to the lowest free lane they fit in.</p>
      </Plain>
      <Plain title="Sound">
        <div class="chips">
          <button
            class={`chip ${muted ? 'on' : ''}`}
            aria-pressed={muted}
            onClick={() => {
              const m = !muted;
              set({ muted: m });
              engine.setMuted(m);
              toast(m ? 'Preview muted. The export keeps its sound.' : 'Preview sound on.');
            }}
          >
            Mute the preview
          </button>
        </div>
      </Plain>
      <Plain title="Background color">
        <ColorRow label="Background color" value={background} onPick={(c) => setSettings({ background: c })} />
      </Plain>
    </Sheet>
  );
}
