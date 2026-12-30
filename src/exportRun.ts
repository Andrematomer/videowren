import { FriendlyError, exportProject, type ExportProgress, type ExportResult } from './exporter.ts';
import { engine } from './engine.ts';
import { blobFor, deselect, getState, reloadMedia, set, toast } from './store.ts';

/** how the last export ended; the Export sheet shows it when it opens again */
export type ExportOutcome = { name: 'done'; result: ExportResult } | { name: 'error'; message: string } | { name: 'setup' };

let ctl: AbortController | null = null;
let outcome: ExportOutcome | null = null;
/** what the last finished export was made from, so pressing Export again without a change can hand back the same files */
let last: { sig: string; result: ExportResult } | null = null;
/** the canvas in the viewport that shows the frame being rendered */
let shown: HTMLCanvasElement | null = null;

export const setExportCanvas = (c: HTMLCanvasElement | null): void => {
  shown = c;
};

/** everything that ends up in the video (the yellow line, the selection and the time of the last edit do not) */
const signature = (): string => {
  const { updated: _u, ...p } = getState().project;
  void _u;
  return JSON.stringify(p);
};

/** the files of the last finished export while nothing that ends up in the video has changed since, otherwise null */
export function currentResult(): ExportResult | null {
  return last && last.sig === signature() ? last.result : null;
}

/** the result of the last run, handed over once */
export function takeOutcome(): ExportOutcome | null {
  const o = outcome;
  outcome = null;
  return o;
}

export function cancelExport(): void {
  cancelled = true;
  ctl?.abort();
}
let cancelled = false;

/**
 * Runs the export while the editor stays on screen: the middle bar shows the progress, the timeline follows the rendering and the viewport
 * shows the frame being made. When it ends, the Export sheet opens again with the files, or with what went wrong (a cancel just closes it).
 */
export async function startExport(): Promise<'same' | 'run'> {
  if (getState().exporting) return 'run';
  engine.pause();
  deselect();
  const sig = signature();
  if (last && last.sig === sig) {
    outcome = { name: 'done', result: last.result };
    toast('Nothing changed since the last export.');
    return 'same';
  }
  const abort = new AbortController();
  ctl = abort;
  cancelled = false;
  outcome = null;
  const from = getState().playhead;
  const progress = (p: ExportProgress) => set({ exportProgress: p });
  const frame = (c: HTMLCanvasElement, t: number) => {
    set({ playhead: t });
    const v = shown;
    if (!v) return;
    const k = Math.min(1, 1080 / Math.max(c.width, c.height));
    const w = Math.max(2, Math.round(c.width * k));
    const h = Math.max(2, Math.round(c.height * k));
    if (v.width !== w || v.height !== h) (v.width = w), (v.height = h);
    v.getContext('2d')?.drawImage(c, 0, 0, w, h);
  };
  const time = (t: number) => set({ playhead: t }); // sound only: the line travels along the timeline, there is no picture to show
  toast('Keep this app open until it is done. The screen stays on.', undefined, 4500);
  set({ exporting: true, sheet: 'none', drawer: null, exportProgress: { part: 1, parts: 1, frame: 0, frames: 1 } });
  try {
    let result: ExportResult;
    try {
      result = await exportProject(getState().project, blobFor, progress, abort.signal, frame, time);
    } catch (e) {
      // Safari: "The object can not be found here" = a stale file handle. Reload the files and try once more.
      if (e instanceof DOMException && e.name === 'NotFoundError') {
        await reloadMedia();
        result = await exportProject(getState().project, blobFor, progress, abort.signal, frame, time);
      } else throw e;
    }
    outcome = { name: 'done', result };
    last = { sig, result };
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') outcome = { name: 'setup' };
    else outcome = { name: 'error', message: e instanceof FriendlyError ? e.message : `Export failed. ${e instanceof Error ? e.message : ''}`.trim() };
  } finally {
    ctl = null;
    // a cancel keeps the line and the frame where the rendering got to; otherwise the line goes back to where it was
    if (!cancelled) set({ playhead: from });
    set({ exporting: false, exportProgress: null, sheet: cancelled ? 'none' : 'export' });
    if (cancelled) outcome = null;
    void engine.showAt(getState().playhead);
  }
  return 'run';
}
