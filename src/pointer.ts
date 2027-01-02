/**
 * "The first pointer of a gesture". The browser says it with isPrimary, but it counts a pen contact that was never released (the window was
 * moved while the pen touched it, so the lift never arrived) as still there, and reports every later pen as not primary: a drag on the divider
 * then did nothing until the page was reloaded. A pen or a mouse is alone of its kind, so for them it always counts; only a finger can be the
 * second of two.
 */
export const isFirst = (e: PointerEvent): boolean => e.isPrimary || e.pointerType !== 'touch';
