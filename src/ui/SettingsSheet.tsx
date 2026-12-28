import { useState } from 'preact/hooks';
import { DEFAULT_PREFS, discardProject, setPrefs, toast, useStore } from '../store.ts';
import { hapticSupported, haptic } from '../haptic.ts';
import { Plain } from './Fold.tsx';
import { Sheet } from './Sheet.tsx';
import { Slider } from './Slider.tsx';

export function SettingsSheet({ onClose }: { onClose: () => void }) {
  const prefs = useStore((s) => s.prefs);
  const hasProject = useStore((s) => s.project.clips.length > 0);
  const [confirm, setConfirm] = useState(false);

  return (
    <Sheet title="Settings" onClose={onClose}>
      <section>
        <h3>New pictures stay for</h3>
        <div class="rate-slider">
          <div class="rate-now num">{prefs.imageSeconds} s</div>
          <Slider label="Seconds a new picture stays" value={prefs.imageSeconds} min={1} max={10} step={1} fineStep={1} valueText={`${prefs.imageSeconds} seconds`} onChange={(v) => setPrefs({ imageSeconds: Math.min(10, Math.max(1, Math.round(v))) })} />
        </div>
      </section>

      <Plain title="Video preview quality" hint="Needs a restart of the app to take effect.">
        <div class="chips" role="group" aria-label="Video preview size">
          {[144, 240, 360].map((n) => (
            <button key={n} class={`chip num ${prefs.previewLong === n ? 'on' : ''}`} aria-pressed={prefs.previewLong === n} onClick={() => setPrefs({ previewLong: n })}>
              {n}p
            </button>
          ))}
        </div>
      </Plain>

      <Plain title="Video preview frame rate" hint="Needs a restart of the app to take effect.">
        <div class="chips" role="group" aria-label="Video preview frame rate">
          {[15, 30, 60].map((n) => (
            <button key={n} class={`chip num ${prefs.previewFps === n ? 'on' : ''}`} aria-pressed={prefs.previewFps === n} onClick={() => setPrefs({ previewFps: n })}>
              {n} fps
            </button>
          ))}
        </div>
      </Plain>

      <Plain title="Photo preview quality" hint="Needs a restart of the app to take effect.">
        <div class="chips" role="group" aria-label="Photo preview size">
          {[240, 360, 720].map((n) => (
            <button key={n} class={`chip num ${prefs.photoLong === n ? 'on' : ''}`} aria-pressed={prefs.photoLong === n} onClick={() => setPrefs({ photoLong: n })}>
              {n}p
            </button>
          ))}
        </div>
      </Plain>

      <Plain title="Keep the screen on">
        <div class="chips" role="group" aria-label="Keep the screen on">
          {([['on', 'Always'], ['work', 'While rendering'], ['off', 'Never']] as const).map(([v, label]) => (
            <button key={v} class={`chip ${prefs.awake === v ? 'on' : ''}`} aria-pressed={prefs.awake === v} onClick={() => setPrefs({ awake: v })}>
              {label}
            </button>
          ))}
        </div>
        
      </Plain>

      <Plain title="When playback ends">
        <div class="chips" role="group" aria-label="When playback ends">
          {([['pause', 'Pause'], ['stop', 'Stop'], ['loop', 'Loop'], ['return', 'Return']] as const).map(([v, label]) => (
            <button key={v} class={`chip ${prefs.onEnd === v ? 'on' : ''}`} aria-pressed={prefs.onEnd === v} onClick={() => setPrefs({ onEnd: v })}>
              {label}
            </button>
          ))}
        </div>
        
      </Plain>

      <Plain title="Time at the playhead" hint="Seconds shows 0:03.50. Frames counts frames from the start. Seconds + frame shows 0:03+12: minute 0, second 3, the 12th frame of that second (frames count from 1).">
        <div class="chips" role="group" aria-label="How the time at the playhead is shown">
          {([['seconds', 'Seconds'], ['frames', 'Frames'], ['both', 'Seconds + frame']] as const).map(([v, label]) => (
            <button key={v} class={`chip ${prefs.timeShow === v ? 'on' : ''}`} aria-pressed={prefs.timeShow === v} onClick={() => setPrefs({ timeShow: v })}>
              {label}
            </button>
          ))}
        </div>
      </Plain>

      <Plain title="Layout" hint="Top-down puts the preview above the timeline, left-right puts them side by side. By window picks by the shape of the screen.">
        <div class="chips" role="group" aria-label="Layout">
          {(['auto', 'rows', 'columns'] as const).map((l) => (
            <button key={l} class={`chip ${prefs.layout === l ? 'on' : ''}`} aria-pressed={prefs.layout === l} onClick={() => setPrefs({ layout: l })}>
              {l === 'auto' ? 'By window' : l === 'rows' ? 'Top-down' : 'Left-right'}
            </button>
          ))}
        </div>
      </Plain>
      <Plain title="Reduce UI motion" hint="Panels, buttons and strips jump straight to where they end up, with no sliding, fading or bouncing. Video playback is not changed.">
        <div class="chips" role="group" aria-label="Reduce UI motion">
          <button class={`chip ${!prefs.reduceMotion ? 'on' : ''}`} aria-pressed={!prefs.reduceMotion} onClick={() => setPrefs({ reduceMotion: false })}>
            Off
          </button>
          <button class={`chip ${prefs.reduceMotion ? 'on' : ''}`} aria-pressed={prefs.reduceMotion} onClick={() => setPrefs({ reduceMotion: true })}>
            On
          </button>
        </div>
      </Plain>
      <Plain title="Timeline strip height">
        <div class="chips" role="group" aria-label="Timeline strip height mode">
          <button class={`chip ${prefs.rowAuto ? 'on' : ''}`} aria-pressed={prefs.rowAuto} onClick={() => setPrefs({ rowAuto: true })}>
            Adaptive
          </button>
          <button class={`chip ${!prefs.rowAuto ? 'on' : ''}`} aria-pressed={!prefs.rowAuto} onClick={() => setPrefs({ rowAuto: false })}>
            Manual
          </button>
        </div>
        {!prefs.rowAuto && (
          <div class="rate-slider">
            <div class="rate-now num">{Math.round(prefs.rowScale * 100)}%</div>
            <Slider label="Timeline strip height" value={prefs.rowScale} min={0.5} max={2} step={0.05} fineStep={0.01} valueText={`${Math.round(prefs.rowScale * 100)} percent`} onChange={(v) => setPrefs({ rowScale: Math.round(v * 100) / 100 })} />
          </div>
        )}
      </Plain>

      {hapticSupported && (
        <Plain title="Vibration">
          <div class="chips" role="group" aria-label="Vibration feedback">
            {([[true, 'On'], [false, 'Off']] as const).map(([v, label]) => (
              <button key={label} class={`chip ${prefs.haptics === v ? 'on' : ''}`} aria-pressed={prefs.haptics === v} onClick={() => { setPrefs({ haptics: v }); if (v) haptic(12); }}>
                {label}
              </button>
            ))}
          </div>
        </Plain>
      )}

      <Plain title="Debug view" hint="Draws every finger (blue), pen (pink) and mouse (yellow) on the screen with its trail, and lists what the app receives with the time. Turn it on before you record a screen video of a problem. It also marks the safe areas of the screen (red top, blue bottom) and the edges of the app (pink) and of the tab bar (green).">
        <div class="chips" role="group" aria-label="Debug view">
          {([[false, 'Off'], [true, 'On']] as const).map(([v, label]) => (
            <button key={label} class={`chip ${prefs.debug === v ? 'on' : ''}`} aria-pressed={prefs.debug === v} onClick={() => setPrefs({ debug: v })}>
              {label}
            </button>
          ))}
        </div>
      </Plain>

      <Plain title="Reset">
        <button
          class="btn"
          disabled={JSON.stringify(prefs) === JSON.stringify(DEFAULT_PREFS)}
          onClick={() => {
            setPrefs({ ...DEFAULT_PREFS });
            toast('Settings are back to their defaults.');
          }}
        >
          Reset settings
        </button>
      </Plain>

      <Plain title="Project">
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
