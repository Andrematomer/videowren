import { FriendlyError, exportProject, type ExportProgress, type ExportResult } from './exporter.ts';
import { engine } from './engine.ts';
import { blobFor, deselect, getState, reloadMedia, set, toast } from './store.ts';

/** how the last export ended; the Export sheet shows it when it opens again */
export type ExportOutcome = { name: 'done'; result: ExportResult } | { name: 'error'; message: string } | { name: 'setup' };

let ctl: AbortController | null = null;
let outcome: ExportOutcome | null = null;

/** the result of the last run, handed over once */
export function takeOutcome(): ExportOutcome | null {
  const o = outcome;
  outcome = null;
  return o;
}

export function cancelExport(): void {
  ctl?.abort();
}

/**
 * Runs the export while the editor stays on screen (the middle bar shows the progress, the rest is read only).
 * When it ends, the Export sheet opens again with the files, or with what went wrong.
 */
export async function startExport(): Promise<void> {
  if (getState().exporting) return;
  engine.pause();
  deselect();
  const abort = new AbortController();
  ctl = abort;
  outcome = null;
  const progress = (p: ExportProgress) => set({ exportProgress: p });
  toast('Keep this app open until it is done. The screen stays on.', undefined, 4500);
  set({ exporting: true, sheet: 'none', drawer: null, exportProgress: { part: 1, parts: 1, frame: 0, frames: 1 } });
  try {
    let result: ExportResult;
    try {
      result = await exportProject(getState().project, blobFor, progress, abort.signal);
    } catch (e) {
      // Safari: "The object can not be found here" = a stale file handle. Reload the files and try once more.
      if (e instanceof DOMException && e.name === 'NotFoundError') {
        await reloadMedia();
        result = await exportProject(getState().project, blobFor, progress, abort.signal);
      } else throw e;
    }
    outcome = { name: 'done', result };
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') outcome = { name: 'setup' };
    else outcome = { name: 'error', message: e instanceof FriendlyError ? e.message : `Export failed. ${e instanceof Error ? e.message : ''}`.trim() };
  } finally {
    ctl = null;
    set({ exporting: false, exportProgress: null, sheet: 'export' });
  }
}
