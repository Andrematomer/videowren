import type { ComponentChildren } from 'preact';
import { updateClip, set, useStore } from '../store.ts';
import type { ChromaKey, Clip, MediaInfo } from '../types.ts';
import { Slider } from './Slider.tsx';
import { ColorRow } from './Drawer.tsx';
import { Eyedropper } from './icons.tsx';

export const DEFAULT_KEY: ChromaKey = { color: '#00b140', similarity: 0.35, offset: 0, feather: 0.2, spill: 0.5 };

type Row = (label: string, value: string, reset: () => void, slider: preact.JSX.Element, key?: undefined, changed?: boolean) => preact.JSX.Element;

/**
 * The Tools tab: things that work on the picture of a video or a still picture (the chroma key), and on a video only (the stabilizer).
 * `row` and `each` come from the drawer, so the sliders look and reset like all the others.
 */
export function ToolsPanel({ clip, index, media, row, each, extra }: { clip: Clip; index: number; media: MediaInfo; row: Row; each: (fn: (i: number) => void) => void; extra?: ComponentChildren }) {
  void media;
  const picking = useStore((s) => s.keyPick);
  const key = clip.keying;
  const setKey = (patch: Partial<ChromaKey> | null) => each((i) => updateClip(i, { keying: patch === null ? undefined : { ...DEFAULT_KEY, ...(clip.keying ?? {}), ...patch } }));
  const pct = (v: number) => `${Math.round(v * 100)}`;
  const slider = (label: string, k: 'similarity' | 'offset' | 'feather' | 'spill', signed = false) => {
    const v = key ? key[k] : DEFAULT_KEY[k];
    return row(
      label,
      pct(v),
      () => setKey({ [k]: DEFAULT_KEY[k] }),
      <Slider label={label} value={Math.round(v * 1000) / 10} min={signed ? -100 : 0} max={100} step={1} fineStep={0.5} valueText={pct(v)} toast={(x) => `${Math.round(x * 10) / 10}`} onChange={(x) => setKey({ [k]: Math.round(x * 10) / 1000 })} />,
      undefined,
      Math.abs(v - DEFAULT_KEY[k]) > 0.0005,
    );
  };
  return (
    <>
      <section>
        <h3>Chroma key</h3>
        <div class="seg" role="group" aria-label="Chroma key">
          <button class={!key ? 'on' : ''} aria-pressed={!key} onClick={() => (set({ keyPick: false }), setKey(null))}>
            Off
          </button>
          <button
            class={key ? 'on' : ''}
            aria-pressed={!!key}
            onClick={() => {
              if (key) return;
              setKey({});
              set({ keyPick: true });
            }}
          >
            On
          </button>
        </div>
        {key && (
          <>
            <div class="key-colors">
              <ColorRow label="Key colour" value={key.color} onPick={(c) => setKey({ color: c })} />
              <button class={`chip key-pick-btn ${picking ? 'on' : ''}`} aria-pressed={picking} onClick={() => set({ keyPick: !picking })}>
                <Eyedropper /> {picking ? 'Tap the picture…' : 'Pick from picture'}
              </button>
            </div>
            {slider('Similarity', 'similarity')}
            {slider('Erode / offset', 'offset', true)}
            {slider('Feather', 'feather')}
            {slider('Spill', 'spill')}
          </>
        )}
      </section>
      {extra}
    </>
  );
}
