import { InfoTip } from './InfoTip.tsx';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { ExportResult } from '../exporter.ts';
import { currentResult, startExport, takeOutcome, type ExportOutcome } from '../exportRun.ts';
import { RATE_STOPS, clampMbps, estimateBytes, fmtMbps, videoBitrate } from '../bitrate.ts';
import { fmtBytes, saveBlob, shareFiles } from '../files.ts';
import { outputSize } from '../geometry.ts';
import { setName, setPrefs, setSettings, toast, useStore } from '../store.ts';
import { fmtTime, planParts, totalOf } from '../timeline.ts';
import type { ExportSettings } from '../types.ts';
import { Check, Download, Share } from './icons.tsx';
import { Sheet } from './Sheet.tsx';
import { Slider } from './Slider.tsx';

const SPLITS: { label: string; value: number | null }[] = [
  { label: 'Off', value: null },
  { label: '15 s', value: 15 },
  { label: '30 s', value: 30 },
  { label: '60 s', value: 60 },
];

const QUALITIES: { label: string; value: ExportSettings['quality'] }[] = [
  { label: 'Low', value: 'small' },
  { label: 'Balanced', value: 'medium' },
  { label: 'High', value: 'high' },
];

function Chips<T>({ options, value, onPick, label }: { options: { label: string; value: T }[]; value: T; onPick: (v: T) => void; label: string }) {
  return (
    <div class="chips" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.label} class={`chip num ${o.value === value ? 'on' : ''}`} aria-pressed={o.value === value} onClick={() => onPick(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

type Phase = ExportOutcome;

export function ExportSheet({ onClose }: { onClose: () => void }) {
  const project = useStore((s) => s.project);
  const [phase, setPhase] = useState<Phase>(() => takeOutcome() ?? { name: 'setup' });
  const [custom, setCustom] = useState(false);
  const [customFps, setCustomFps] = useState(() => ![24, 30, 60].includes(project.settings.fps));
  const [customRate, setCustomRate] = useState(() => project.settings.bitrateMbps !== null);
  const [note, setNote] = useState('');

  const s = project.settings;
  const total = totalOf(project.clips);
  const parts = planParts(total, s.splitSeconds, s.equalParts, s.fps);
  const size = outputSize(project);
  const isCustomValue = s.splitSeconds !== null && !SPLITS.some((x) => x.value === s.splitSeconds);
  const showSlider = customRate;
  const vbps = videoBitrate(s, size.w, size.h);
  const withSound = project.clips.some((c) => c.volume > 0 && project.media[c.mediaId]?.hasAudio);
  // nothing that ends up in the video changed since the last export: the button saves or shares those files instead of rendering again
  const cached = useMemo(() => currentResult(), [project, phase]);
  const longest = parts.reduce((m, p) => Math.max(m, p.end - p.start), 0);

  const run = () => {
    setNote('');
    void startExport().then((r) => {
      if (r !== 'same') return;
      const o = takeOutcome();
      if (o) setPhase(o);
    });
  };

  const close = onClose;
  // a secret word in the file name box switches the Debug view switch on in Settings (or off again); the name itself stays as it was
  const nameBefore = useRef(project.name);
  const onName = (v: string) => {
    const word = v.trim().toLowerCase();
    if (word === '__debug__' || word === '__nodebug__') {
      const on = word === '__debug__';
      setName(nameBefore.current);
      setPrefs(on ? { debugUnlocked: true } : { debugUnlocked: false, debug: false });
      toast(on ? 'Debug view is in Settings now.' : 'Debug view is hidden again.');
      return;
    }
    setName(v);
  };

  const setN = (patch: Partial<ExportSettings>) => setSettings(patch);

  return (
    <Sheet title={phase.name === 'done' ? (phase.result.parts.every((p) => p.name.endsWith('.m4a')) ? 'Your audio' : 'Your videos') : 'Export'} onClose={close}>
      {phase.name === 'setup' && (
        <>
          <section>
            <h3>File name</h3>
            <input class="name-field" value={project.name} onFocus={() => (nameBefore.current = project.name)} onInput={(e) => onName((e.currentTarget as HTMLInputElement).value)} aria-label="File name" maxLength={60} autocomplete="off" />
          </section>
          <section>
            <h3>Contents</h3>
            <div class="sw-pair">
              <label class="sw-row">
                <span>
                  Video<InfoTip label="video">Off makes a sound-only file (.m4a).</InfoTip>
                </span>
                <input type="checkbox" role="switch" class="sw" checked={s.video !== false} onChange={(e) => setN({ video: (e.currentTarget as HTMLInputElement).checked })} />
              </label>
              <label class="sw-row">
                <span>
                  Audio<InfoTip label="audio">Off makes a silent video. With both off there is nothing to export.</InfoTip>
                </span>
                <input type="checkbox" role="switch" class="sw" checked={s.audio !== false} onChange={(e) => setN({ audio: (e.currentTarget as HTMLInputElement).checked })} />
              </label>
            </div>
          </section>
          <section>
            <h3>Split into files</h3>
            <div class="chips">
              {SPLITS.map((o) => (
                <button key={o.label} class={`chip num ${!custom && s.splitSeconds === o.value ? 'on' : ''}`} onClick={() => (setCustom(false), setN({ splitSeconds: o.value }))}>
                  {o.label}
                </button>
              ))}
              <button class={`chip ${custom || isCustomValue ? 'on' : ''}`} onClick={() => (setCustom(true), setN({ splitSeconds: s.splitSeconds ?? 45 }))}>
                Custom
              </button>
            </div>
            {(custom || isCustomValue) && (
              <label class="field">
                Seconds per file
                <input
                  class="num"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={3600}
                  value={s.splitSeconds ?? 45}
                  onInput={(e) => {
                    const v = Number((e.currentTarget as HTMLInputElement).value);
                    if (v >= 1) setN({ splitSeconds: Math.min(3600, Math.round(v)) });
                  }}
                />
              </label>
            )}
            {s.splitSeconds !== null && (
              <label class="check">
                <input type="checkbox" checked={s.equalParts} onChange={(e) => setN({ equalParts: (e.currentTarget as HTMLInputElement).checked })} />
                Make all files the same length
              </label>
            )}
            <PartsBar parts={parts} total={total} />
          </section>

          <section>
            <h3>Frame rate</h3>
            <div class="chips" role="group" aria-label="Frame rate">
              {[24, 30, 60].map((n) => (
                <button key={n} class={`chip num ${!customFps && s.fps === n ? 'on' : ''}`} aria-pressed={!customFps && s.fps === n} onClick={() => (setCustomFps(false), setN({ fps: n }))}>
                  {n} fps
                </button>
              ))}
              <button class={`chip ${customFps ? 'on' : ''}`} aria-pressed={customFps} onClick={() => setCustomFps(true)}>
                Custom
              </button>
            </div>
            {customFps && (
              <div class="rate-slider">
                <div class="rate-now num">{s.fps} fps</div>
                <Slider label="Frame rate" value={s.fps} min={1} max={60} step={1} fineStep={1} valueText={`${s.fps} frames per second`} onChange={(v) => setN({ fps: Math.max(1, Math.min(60, Math.round(v))) })} />
              </div>
            )}
          </section>

          <section>
            <h3>Quality</h3>
            <div class="chips" role="group" aria-label="Video quality">
              {QUALITIES.map((q) => (
                <button key={q.value} class={`chip ${!showSlider && s.quality === q.value ? 'on' : ''}`} aria-pressed={!showSlider && s.quality === q.value} onClick={() => (setCustomRate(false), setN({ quality: q.value, bitrateMbps: null }))}>
                  {q.label}
                </button>
              ))}
              <button
                class={`chip ${showSlider ? 'on' : ''}`}
                aria-pressed={showSlider}
                onClick={() => {
                  setCustomRate(true);
                  if (s.bitrateMbps === null) setN({ bitrateMbps: clampMbps(Math.round((vbps / 1e6) * 20) / 20) });
                }}
              >
                Custom
              </button>
            </div>
            {showSlider && s.bitrateMbps !== null && (
              <div class="rate-slider">
                <div class="rate-now num">{fmtMbps(s.bitrateMbps * 1e6)}</div>
                <Slider label="Video bitrate" value={s.bitrateMbps} min={RATE_STOPS[0]} max={RATE_STOPS[RATE_STOPS.length - 1]!} log step={0.05} fineStep={0.01} valueText={`${s.bitrateMbps} megabits per second`} onChange={(v) => setN({ bitrateMbps: Math.round(v * 100) / 100 })} />
              </div>
            )}
            <p class="hint num">
              {s.video === false ? 'Audio only, M4A' : `${size.w}×${size.h}, MP4`}
              {longest > 0 && ` · up to about ${fmtBytes(estimateBytes(vbps, longest, withSound))}${parts.length > 1 ? ' per file' : ''}`}
            </p>
          </section>

          {cached ? (
            <SaveBar result={cached} />
          ) : (
            <button class="cta" onClick={run} disabled={parts.length === 0 || (s.video === false && s.audio === false)}>
              {parts.length > 1 ? `Export ${parts.length} files` : s.video === false ? 'Export audio' : 'Export video'}
            </button>
          )}
        </>
      )}

      {phase.name === 'error' && (
        <div class="running">
          <p class="big">Export stopped</p>
          <p class="hint">{phase.message}</p>
          <button class="btn" onClick={() => setPhase({ name: 'setup' })}>
            Back to settings
          </button>
        </div>
      )}

      {phase.name === 'done' && <Done result={phase.result} onBack={() => setPhase({ name: 'setup' })} />}
    </Sheet>
  );
}

function PartsBar({ parts, total }: { parts: ReturnType<typeof planParts>; total: number }) {
  if (parts.length === 0) return null;
  const first = parts[0]!.end - parts[0]!.start;
  const last = parts[parts.length - 1]!.end - parts[parts.length - 1]!.start;
  // only a real leftover piece is striped: when all parts are the same length there is nothing to point out
  const shorterLast = parts.length > 1 && last < first - 0.05;
  return (
    <div class="plan">
      <div class="plan-bar" aria-hidden="true">
        {parts.map((p, i) => (
          <i key={i} class={i === parts.length - 1 && shorterLast ? 'rem' : ''} style={{ flexGrow: p.end - p.start }} />
        ))}
      </div>
      <p class="num">
        {parts.length === 1 ? '1 file' : `${parts.length} files`} · {parts.length <= 4 ? parts.map((p) => fmtTime(p.end - p.start, 0)).join(' + ') : `${fmtTime(parts[0]!.end - parts[0]!.start, 0)} each, last ${fmtTime(parts[parts.length - 1]!.end - parts[parts.length - 1]!.start, 0)}`} · {fmtTime(total, 0)} total
      </p>
    </div>
  );
}

function Done({ result, onBack }: { result: ExportResult; onBack: () => void }) {
  const { parts, warnings } = result;
  const [saved, setSaved] = useState<Set<string>>(new Set());
  return (
    <>
      <ul class="results">
        {parts.map((p) => (
          <li key={p.name} class={saved.has(p.name) ? 'saved' : ''}>
            <div>
              <b>{p.name}</b>
              <span class="num">
                {fmtTime(p.seconds, 1)} · {fmtBytes(p.blob.size)}
              </span>
            </div>
            {saved.has(p.name) && <Check />}
          </li>
        ))}
      </ul>
      {warnings.map((w) => (
        <p class="warn" key={w}>
          {w}
        </p>
      ))}
      <SaveBar result={result} onSaved={(name) => setSaved((o) => new Set(o).add(name))} />
      <button class="btn" onClick={onBack}>
        Back to settings
      </button>
    </>
  );
}

/** the button that hands the finished files over: the share sheet on a phone, a download on a computer */
function SaveBar({ result, onSaved }: { result: ExportResult; onSaved?: (name: string) => void }) {
  const { parts } = result;
  const [saved, setSaved] = useState(0);
  const [shared, setShared] = useState(0);
  const [note, setNote] = useState('');
  const sharing = useRef(false);

  // Phones: one button that opens the share sheet (Save Video, Save to Files, Drive...). It is the only way a web
  // app can reach the gallery, and it avoids the browser's own download viewer, which traps iPhone home-screen apps.
  // Computers: one button that downloads. Sharing stays available as a small second choice where the system has it.
  const phone = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const canShare = typeof navigator.canShare === 'function' && navigator.canShare({ files: parts.map((p) => new File([p.blob], p.name, { type: p.blob.type || 'video/mp4' })) });
  const viaSheet = phone && canShare;

  const download = () => {
    parts.forEach((p, i) =>
      setTimeout(() => {
        saveBlob(p.name, p.blob);
        onSaved?.(p.name);
        setSaved((n) => n + 1);
      }, i * 500),
    );
  };
  const shareAll = async () => {
    if (sharing.current) return; // a second tap while the share sheet is opening would send everything twice
    sharing.current = true;
    try {
      const r = await shareFiles(parts);
      if (r === 'shared') {
        setShared((n) => n + 1);
        setNote('');
      } else if (r === 'unsupported') {
        setNote('Sharing is not available here, so the files are being downloaded.');
        download();
      }
    } finally {
      setTimeout(() => (sharing.current = false), 800);
    }
  };
  const n = parts.length;
  return (
    <>
      {note && <p class="hint">{note}</p>}
      {viaSheet && (
        <div class="tip-line">
          Saving to your gallery
          <InfoTip label="saving">In the sheet, choose Save Video for your gallery or Save to Files. Sharing again adds copies.</InfoTip>
        </div>
      )}
      {shared > 0 && (
        <p class="ok" role="status">
          <Check /> Sent to the share sheet{shared > 1 ? ` (${shared} times)` : ''}.
        </p>
      )}
      {viaSheet ? (
        <button class={`cta ${shared > 0 ? 'again' : ''}`} onClick={shareAll}>
          {shared > 0 ? <Check /> : <Share />} {shared > 0 ? 'Done. Save again' : n > 1 ? `Save or share all ${n}` : 'Save or share'}
        </button>
      ) : (
        <>
          <button class={`cta ${saved > 0 ? 'again' : ''}`} onClick={download}>
            {saved > 0 ? <Check /> : <Download />} {saved > 0 ? 'Saved. Download again' : n > 1 ? `Download all ${n}` : 'Download'}
          </button>
          {canShare && (
            <button class="btn" onClick={shareAll}>
              <Share /> Share…
            </button>
          )}
        </>
      )}
    </>
  );
}
