import { useEffect, useRef } from 'preact/hooks';
import { getState, onChange } from '../store.ts';

/**
 * Debug view (Settings): draws every finger, pen and mouse pointer on the screen and logs what the page receives,
 * so a screen recording shows exactly what happened. Not pretty on purpose.
 */
interface Pt {
  type: string;
  x: number;
  y: number;
  p: number;
  b: number;
  down: boolean;
  endedAt: number;
  trail: [number, number][];
  moves: number;
  x0: number;
  y0: number;
  t0: number;
  target: string;
}

const COLOR: Record<string, string> = { touch: '#00e5ff', pen: '#ff40ff', mouse: '#ffe600' };

function nameOf(t: EventTarget | null): string {
  let el = t instanceof Element ? t : null;
  for (let i = 0; el && i < 4; i++, el = el.parentElement) {
    const a = el.getAttribute('aria-label');
    if (a) return `"${a}"`;
    const c = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
    if (c && i === 0) return `${el.tagName.toLowerCase()}.${c}`;
    if (c) return `${el.tagName.toLowerCase()}.${c}`;
  }
  return t instanceof Element ? t.tagName.toLowerCase() : '?';
}

export function DebugOverlay() {
  const cv = useRef<HTMLCanvasElement>(null);
  const log = useRef<HTMLPreElement>(null);
  useEffect(() => {
    const canvas = cv.current!;
    const out = log.current!;
    // which device and way of running this is, so two recordings can be told apart
    const ua = navigator.userAgent;
    const platform = `${/iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) && navigator.maxTouchPoints > 1 ? 'iPadOS' : /Mac/.test(ua) ? 'macOS' : 'other'} ${window.matchMedia('(display-mode: standalone)').matches ? 'app' : 'browser'}`;
    // the safe areas of the screen (the notch, the home bar), read from the CSS env() values
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
    document.body.appendChild(probe);
    const safe = () => {
      const c = getComputedStyle(probe);
      return { t: parseFloat(c.paddingTop) || 0, r: parseFloat(c.paddingRight) || 0, b: parseFloat(c.paddingBottom) || 0, l: parseFloat(c.paddingLeft) || 0 };
    };
    // the viewport units as the browser reports them (a home-screen app that is shorter than the screen shows it here: lvh/vh far below the screen)
    const units = document.createElement('div');
    units.style.cssText = 'position:fixed;left:0;top:0;width:0;visibility:hidden;pointer-events:none';
    for (const u of ['vh', 'lvh', 'svh', 'dvh']) {
      const d = document.createElement('div');
      d.style.height = `100${u}`;
      units.appendChild(d);
    }
    document.body.appendChild(units);
    const unitLine = () => [...units.children].map((d, i) => `${['vh', 'lvh', 'svh', 'dvh'][i]} ${(d as HTMLElement).offsetHeight}`).join(' ');
    const osVer = /OS (\d+)[_.](\d+)/.exec(ua)?.slice(1, 3).join('.') ?? '-';
    const rectOf = (q: string) => document.querySelector(q)?.getBoundingClientRect();
    const pts = new Map<number, Pt>();
    const lines: string[] = [];
    let touches = 0;
    let dirty = true;
    let raf = 0;
    const T0 = performance.now();
    const now = () => ((performance.now() - T0) / 1000).toFixed(3);
    const say = (s: string) => {
      lines.push(`${(+now()).toFixed(2)} ${s}`);
      if (lines.length > 9) lines.shift();
      dirty = true;
    };
    // the size of the canvas is read from the canvas itself (it fills the screen by CSS): after a turn of the phone window.innerWidth / innerHeight can still be the old
    // ones for a moment, and a buffer made from them is stretched on the screen (round touch marks become tall ovals)
    const boxW = () => canvas.clientWidth || innerWidth;
    const boxH = () => canvas.clientHeight || innerHeight;
    const fit = () => {
      const d = window.devicePixelRatio || 1;
      canvas.width = Math.round(boxW() * d);
      canvas.height = Math.round(boxH() * d);
      dirty = true;
    };
    fit();
    const ptr = (e: PointerEvent, what: string) => {
      let p = pts.get(e.pointerId);
      if (!p) {
        p = { type: e.pointerType, x: e.clientX, y: e.clientY, p: e.pressure, b: e.buttons, down: false, endedAt: 0, trail: [], moves: 0, x0: e.clientX, y0: e.clientY, t0: performance.now(), target: '' };
        pts.set(e.pointerId, p);
      }
      if (what !== 'CANCEL') {
        p.x = e.clientX;
        p.y = e.clientY;
        p.p = e.pressure;
        p.b = e.buttons;
        p.trail.push([p.x, p.y]);
        if (p.trail.length > 30) p.trail.shift();
      }
      if (what === 'move' && !p.down) p.endedAt = 0; // hovering again
      if (what === 'move' && p.down && e.pointerType !== 'touch' && e.buttons === 0) {
        p.down = false;
        p.endedAt = performance.now();
      }
      if (what === 'down') {
        p.down = true;
        p.endedAt = 0;
        p.x0 = p.x;
        p.y0 = p.y;
        p.t0 = performance.now();
        p.moves = 0;
        p.trail = [[p.x, p.y]];
        p.target = nameOf(e.target);
        say(`DOWN ${e.pointerType[0]}${e.pointerId % 100}${e.isPrimary ? '' : ' (not primary)'} ${Math.round(p.x)},${Math.round(p.y)} ${p.target}`);
      } else if (what === 'move') {
        p.moves++;
      } else {
        p.down = false;
        p.endedAt = performance.now();
        const dist = Math.round(Math.hypot(p.x - p.x0, p.y - p.y0));
        say(`${what.toUpperCase()} ${e.pointerType[0]}${e.pointerId % 100} ${Math.round(performance.now() - p.t0)}ms ${dist}px`);
      }
      dirty = true;
    };
    // a mouse or pen that leaves the window (or a window that loses focus) sends no more events: its marker would stay on the screen for good
    const gone = (why: string) => {
      const t = performance.now();
      for (const p of pts.values()) {
        if (p.type === 'touch' || (!p.down && p.endedAt)) continue;
        p.down = false;
        p.endedAt = t;
      }
      say(why);
    };
    const on = <E extends Event = Event>(n: string, f: (e: E) => void) => {
      window.addEventListener(n, f as EventListener, { capture: true, passive: true });
      return () => window.removeEventListener(n, f as EventListener, true);
    };
    const offs = [
      on<PointerEvent>('pointerdown', (e) => ptr(e, 'down')),
      on<PointerEvent>('pointermove', (e) => ptr(e, 'move')),
      on<PointerEvent>('pointerup', (e) => ptr(e, 'up')),
      on<PointerEvent>('pointercancel', (e) => ptr(e, 'CANCEL')),
      on<TouchEvent>('touchstart', (e) => {
        touches = e.touches.length;
        say(`TS${e.touches.length}`);
      }),
      on<TouchEvent>('touchend', (e) => {
        touches = e.touches.length;
        say(`TE${e.touches.length}`);
      }),
      on<TouchEvent>('touchcancel', (e) => {
        touches = e.touches.length;
        say(`TCANCEL${e.touches.length}`);
      }),
      on<MouseEvent>('click', (e) => {
        say(`click ${nameOf(e.target)}`);
        // where the tabs stand a moment after one is tapped (a tab that shifts on a phone can then be measured instead of guessed)
        if ((e.target as Element | null)?.closest?.('.tabbar > .tab'))
          window.setTimeout(() => {
            const tabs = [...document.querySelectorAll('.tabbar > .tab')].map((t) => t.getBoundingClientRect());
            const bar = document.querySelector('.tabbar')?.getBoundingClientRect();
            say(`tabs x ${tabs.map((r) => Math.round(r.x)).join(' ')} | w ${tabs.map((r) => Math.round(r.width)).join(' ')} | bar ${bar ? `${Math.round(bar.x)} ${Math.round(bar.width)}` : '-'}`);
          }, 450);
      }),
      on<MouseEvent>('contextmenu', (e) => say(`ctxmenu ${nameOf(e.target)}`)),
      on<KeyboardEvent>('keydown', (e) => say(`key ${e.ctrlKey ? 'Ctrl+' : ''}${e.metaKey ? 'Cmd+' : ''}${e.shiftKey ? 'Shift+' : ''}${e.altKey ? 'Alt+' : ''}${e.key}${e.repeat ? ' (repeat)' : ''} in ${nameOf(e.target)}`)),
      on('beforeinput', (e) => say(`beforeinput ${(e as InputEvent).inputType}`)),
      on('focusin', (e) => say(`focus ${nameOf(e.target)}`)),
      on('resize', () => {
        fit();
        say(`resize ${innerWidth}x${innerHeight}`);
      }),
      on('visibilitychange', () => say(`visibility ${document.visibilityState}`)),
      on('blur', () => gone('window blur')),
      on('pointerout', (e) => (e as PointerEvent).relatedTarget === null && (e as PointerEvent).pointerType !== 'touch' && gone('left the window')),
      on('gesturestart', () => say('gesturestart (iOS)')),
    ];
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const t = performance.now();
      for (const [id, p] of pts) if (!p.down && p.endedAt && t - p.endedAt > 900) pts.delete(id);
      if (canvas.width !== Math.round(boxW() * (window.devicePixelRatio || 1)) || canvas.height !== Math.round(boxH() * (window.devicePixelRatio || 1))) fit();
      if (!dirty && !pts.size) return;
      dirty = false;
      const d = window.devicePixelRatio || 1;
      const g = canvas.getContext('2d')!;
      g.setTransform(d, 0, 0, d, 0, 0);
      g.clearRect(0, 0, boxW(), boxH());
      g.font = '11px ui-monospace, Menlo, Consolas, monospace';
      g.textBaseline = 'top';
      let n = 0;
      for (const [id, p] of pts) {
        const c = COLOR[p.type] ?? '#fff';
        const fade = p.down ? 1 : Math.max(0.15, 1 - (t - p.endedAt) / 900);
        g.globalAlpha = fade;
        g.strokeStyle = c;
        g.fillStyle = c;
        g.lineWidth = 2;
        g.beginPath();
        p.trail.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
        g.stroke();
        g.beginPath();
        g.arc(p.x, p.y, 26 + p.p * 14, 0, Math.PI * 2);
        g.stroke();
        g.beginPath();
        g.moveTo(p.x - 40, p.y);
        g.lineTo(p.x + 40, p.y);
        g.moveTo(p.x, p.y - 40);
        g.lineTo(p.x, p.y + 40);
        g.stroke();
        const label = `${p.type}#${id} ${Math.round(p.x)},${Math.round(p.y)} p${p.p.toFixed(2)} ${p.down ? 'DOWN' : 'up'}`;
        const w = g.measureText(label).width + 6;
        const lx = Math.min(Math.max(2, p.x + 30), boxW() - w - 2);
        const ly = Math.min(Math.max(2, p.y - 46), boxH() - 16);
        g.fillStyle = 'rgba(0,0,0,0.78)';
        g.fillRect(lx, ly, w, 15);
        g.fillStyle = c;
        g.fillText(label, lx + 3, ly + 2);
        if (p.down) n++;
      }
      g.globalAlpha = 1;
      // where the safe areas are (red = top, blue = bottom, the home bar sits in it), and where the app and its tab bar end
      const sf = safe();
      g.fillStyle = 'rgba(255,60,60,0.28)';
      g.fillRect(0, 0, boxW(), sf.t);
      g.fillStyle = 'rgba(60,140,255,0.32)';
      g.fillRect(0, boxH() - sf.b, boxW(), sf.b);
      g.textBaseline = 'top';
      const app = rectOf('.app');
      const tab = rectOf('.tabbar');
      g.lineWidth = 1;
      g.strokeStyle = '#ff40ff';
      if (app) g.strokeRect(app.left + 0.5, app.top + 0.5, app.width - 1, app.height - 1);
      g.strokeStyle = '#00ff7f';
      if (tab) g.strokeRect(tab.left + 0.5, tab.top + 0.5, tab.width - 1, tab.height - 1);
      // one line only: the newest event first, older ones after it (the line is cut on its right side)
      // each line is its own box, so the dark backdrop follows the shape of the text like subtitles (instead of one bar from edge to edge)
      const vv = window.visualViewport;
      const app2 = rectOf('.app');
      const tab2 = rectOf('.tabbar');
      const screenLine = `win ${innerWidth}x${innerHeight} box ${boxW()}x${boxH()} scr ${screen.width}x${screen.height} vv ${vv ? Math.round(vv.height) : '-'} safe t${sf.t} b${sf.b} l${sf.l} r${sf.r} | app ${app2 ? `${Math.round(app2.top)}-${Math.round(app2.bottom)}` : '-'} tabs ${tab2 ? `${Math.round(tab2.top)}-${Math.round(tab2.bottom)}` : '-'}`;
      const standalone = (navigator as unknown as { standalone?: boolean }).standalone;
      const viewLine = `${unitLine()} | doc ${document.documentElement.clientHeight} vvTop ${vv ? Math.round(vv.offsetTop) : '-'} sa ${standalone === undefined ? '-' : standalone ? 1 : 0} ua-os ${osVer}`;
      const texts = [`${platform} | ${n}p ${touches}t`, screenLine, viewLine, ...[...lines].reverse()];
      out.replaceChildren(...texts.map((t) => {
        const d = document.createElement('div');
        const sp = document.createElement('span');
        sp.textContent = t;
        d.appendChild(sp);
        return d;
      }));
    };
    // what the app itself decides: selection and mode changes, and the transform box appearing and disappearing in the page
    const brief = () => {
      const g = getState();
      return `sel${g.selected} m${g.multi.length} gap${g.gap ? g.gap.track : '-'} e${g.handles ? 1 : 0} bx${g.boxMode ? 1 : 0} dr${g.drawer ?? '-'} p${g.playing ? 1 : 0}`;
    };
    let last = brief();
    const offState = onChange(() => {
      const b = brief();
      if (b !== last) {
        last = b;
        say('S ' + b);
      }
    });
    let boxOn = !!document.querySelector('.tbox');
    const mo = new MutationObserver(() => {
      const on = !!document.querySelector('.tbox');
      if (on !== boxOn) {
        boxOn = on;
        say(on ? 'BOX+' : 'BOX-');
      }
    });
    mo.observe(document.body, { childList: true, subtree: true });
    raf = requestAnimationFrame(draw);
    say('debug view on');
    say('S ' + last);
    return () => {
      cancelAnimationFrame(raf);
      probe.remove();
      units.remove();
      offState();
      mo.disconnect();
      offs.forEach((f) => f());
    };
  }, []);
  return (
    <div class="debug-view" aria-hidden="true">
      <canvas ref={cv} />
      <pre ref={log} />
    </div>
  );
}
