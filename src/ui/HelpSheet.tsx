import { useState } from 'preact/hooks';
import { browserInfo, checkSupport } from '../support.ts';
import { Collapse } from './Fold.tsx';
import { Sheet } from './Sheet.tsx';

/** The manual. */
export function HelpSheet({ onClose }: { onClose: () => void }) {
  // one section open at a time: opening another folds the first
  const [openT, setOpenT] = useState<string | null>(null);
  const at = (t: string) => ({ open: openT === t, onToggle: () => setOpenT(openT === t ? null : t) });
  return (
    <Sheet title="Help" onClose={onClose}>
      <Collapse title="Timeline" {...at("Timeline")}>
        <p>Every clip is a strip on a lane, and every lane takes any kind of clip. Lane 0 is where things start; higher lanes draw on top, lower lanes underneath, and two empty lanes are always open beyond the last one in use. The yellow line is fixed: scroll the timeline under it to move through the video, and pinch to zoom. The darker areas before 0 and after the last clip are outside the video.</p>
      </Collapse>
      <Collapse title="Strips and gaps" {...at("Strips and gaps")}>
        <p>Tap a strip to select it (the yellow line glides to it). Tap it again for edit mode (trim handles appear and the strip zooms to fill the middle of the timeline); tap once more for select mode. The zoom stays as it is. Tapping the picked picture in the preview switches the mode too, and picking a strip in the preview zooms the timeline to it. Tap empty space to let go. Moving the yellow line does not deselect the strip: when the line leaves it, its box and tabs hide until the line is back on it. The middle bar has three sets. Nothing selected: Play, Microphone (record), Simplify timeline, Fit/Fill, Split, Clipboard, Undo, Redo. A strip selected: Previous key, Key, Next key, Fit/Fill, Delete, Undo, Redo. Edit mode: Previous key, Key, Next key, Reset transform, Replace, Duplicate, Undo, Redo. The arrows jump to the first frame, every key and the last frame of the strip. To trade height between preview and timeline, drag the middle bar or the ruler (the numbers on top of the timeline) up or down: a tap or a hold without moving does nothing else. While you pull a handle the preview shows two halves, the first and the last frame of the strip. Press and hold a strip until it lifts, then drag it in time or to another lane; it snaps to its neighbors, and if you drop it on top of another strip it moves to the next free lane. Tap empty space between two strips to pick the gap (dark red); tap its trash can to close it. Everything after it moves earlier, and anything that would then collide hops to the next free lane.</p>
      </Collapse>
      <Collapse title="Tabs" {...at("Tabs")}>
        <p>The tabs under the timeline raise a drawer over the lower part of the timeline. Tap the open tab again, or anywhere outside the drawer, to put it away. Video: Speed, Look, Effects (Effects holds the volume and the sound effects reverb, echo, distortion and muffle as well as the picture effects). Text: Font, Fill, Outline, Look, Effects. Tabs show in edit mode only; type a text by tapping it on the preview (the keyboard opens, tap again to close it). A text can't be cropped, so its fit, fill and snaps always fit. Adjustment layer (Add → Adjustment): its Look and Effects apply to everything below it; with nothing selected it covers the whole timeline, with one strip selected that strip's range, with several strips the span from the first start to the last end. Every strip also has Replace as its first tab. Look has opacity, brightness, contrast, saturation, warmth and hue. Tap a slider's name to reset it.</p>
      </Collapse>
      <Collapse title="Place the picture on the canvas" {...at("Place the picture on the canvas")}>
        <p>Touch the preview. One finger moves the clip. Two fingers pinch to zoom and twist to turn it. Hold still for a moment and it moves ten times slower, for exact placement. It snaps to the middle, the frame edges, quarter turns, "fits the whole frame", "fills the frame", and to the sides and middles of the other pictures. The fit/fill button in the middle bar switches between fit and fill (in edit mode it resets the crop). A picture can be dragged until only a tenth of it is left in the frame.</p>
        <p>Drag a picture with one finger until the finger rests (a moment) on the middle of a side of the canvas to snap it to that half, or on a corner to snap it to that quarter. A ghost shows where it will go; lift the finger to apply. Half and quarter snaps always fill the area and crop what sticks out.</p>
      </Collapse>
      <Collapse title="Select mode and edit mode" {...at("Select mode and edit mode")}>
        <p>Tap a picture to select it: its box appears (select mode). All the handles scale it evenly, and the round handle on top turns it. Tap the picture again for edit mode (the box and the strip turn red): the handles now crop, and moving or pinching the picture moves it behind a frame that stays put, which is another way to crop. In the timeline, edit mode lets you drag the strip sideways to slide the picture inside it. The reset button in the middle bar (edit mode) clears the crop and the placement.</p>
        <p>Hold a finger on empty canvas, or on another picture, then drag to draw a selection box: every picture it touches is picked, and picked pictures glow yellow.</p>
      </Collapse>
      <Collapse title="Fine control" {...at("Fine control")}>
        <p>Everything you drag has a precision mode, like the iPhone Photos app: hold your finger still anywhere along the drag for a moment and it switches to slow motion from that point. It glows while it is on.</p>
      </Collapse>
      <Collapse title="Add" {...at("Add")}>
        <p>With nothing selected, the first tab is Add (the square with a plus): Media (videos, pictures, sound), Record audio, Text, Color, Adjustment and Clipboard (a picture, video or text you copied; Ctrl+V works too). One item is placed at the yellow line right away. Several wait in a pile with their thumbnails (videos already start preparing their preview copies): drag the pile onto a timeline lane (the yellow outline, joined to your finger by a line, shows where it will land) or onto the preview (everything starts at the yellow line, each on its own lane). Recording: with nothing selected the button at the left of the middle bar is a microphone. Tap it to start recording at once (the timeline plays without sound) and tap it again to stop. The middle bar shows Recording with the length of the take, the bottom bar shows the microphone level, and nothing else can be touched meanwhile. Hold a strip (or several selected ones) and drag it up over the preview to put it at the yellow line on layers of its own. While you drag a pile or strips, the bars under the timeline slide away and the timeline takes four fifths of the screen; the preview can never be smaller than a fifth. The middle bar and the ruler can be dragged to give the preview or the timeline more room.</p>
      </Collapse>
      <Collapse title="Export" {...at("Export")}>
        <p>Pick quality and, if you want, split the video into parts of a fixed length. After exporting, use Share to send the files or save them to your gallery.</p>
      </Collapse>
      <Collapse title="About VideoWren" {...at("About VideoWren")}>
        <p>VideoWren is a mobile video editor that fits in your pocket: small, offline and free. It runs entirely on this device. Nothing is uploaded, there is no account and no watermark, and there are no trackers or analytics of any kind. Your videos never leave your phone.</p>
        <p>It was built by one person who was tired of 5 MB upload limits and 2 GB editors. The source is on GitHub (Andrematomer/videowren).</p>
      </Collapse>
      <Collapse title="About this device" {...at("About this device")}>
        <p>A tick means this browser has the feature; a cross means it does not. A cross on video decoding or encoding means the editor cannot work here (old iOS before 16.4, or a browser without WebCodecs, such as Firefox on some systems). A cross on audio means exports have no sound. A cross on saved project or offline use means the project is not remembered or the app needs a connection.</p>
        <ul class="checks">
          {checkSupport().rows.map((r) => (
            <li key={r.name} class={r.ok ? 'yes' : 'no'}>
              {r.ok ? '✓' : '✗'} {r.name}
              {!r.ok && <small> {r.missing}</small>}
            </li>
          ))}
        </ul>
        <p class="hint small-print">{browserInfo()}</p>
      </Collapse>
    </Sheet>
  );
}
