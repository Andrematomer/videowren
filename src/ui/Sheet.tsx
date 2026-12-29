import type { ComponentChildren } from 'preact';
import { useEffect } from 'preact/hooks';

/**
 * A project-level panel (Help, Canvas, Settings, Export, Timeline). It is the same panel as the clip drawer
 * (`.drawer`): it rises over the lower timeline, keeps the tab bar visible, and closes with its tab, a touch outside it, or Escape
 * (no title and no close button: the tab that is lit says what it is, and the room is better used by the content).
 */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ComponentChildren }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  return (
    <div class="drawer sheet-panel" role="dialog" aria-label={title}>
      <div class="sheet-body">{children}</div>
    </div>
  );
}
