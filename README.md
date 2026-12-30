# VideoWren

<p align="center"><img src="public/icons/icon-192.png" width="128" alt="VideoWren"></p>

**A mobile video editor that fits in your pocket.** Small, offline, free, and no trackers or analytics.

Ever tried to send a video to Discord and been greeted by the **5 MB limit**? Or needed to cut ten
seconds out of a clip and ended up downloading a 2 GB video editor you will never open again? Or
wanted to post a long video as Stories, only to find it cut off at the wrong second?

VideoWren is the answer: a **multi-lane non-linear editor (NLE)** that fits on a phone and weighs next to nothing: stack videos,
pictures, text and sound on layers, place them freely in time, and export as one file or as several files of a
fixed length (for example 60-second parts for Instagram Stories).

Runs entirely in the browser. No account, no upload, no watermark, no ads, and no trackers or analytics: nothing about you or your videos ever leaves the device.

> **Work in progress.** VideoWren is still under active development. Things change often and bugs are likely, so keep your original videos and do not rely on it for anything you cannot redo.

**Try it:** https://videowren.web.app/

It works as a normal web page. Installing it as an app is optional: that only adds offline use and
full-screen mode.

## Install on your phone (optional)

- **Android (Chrome):** the Install button on the welcome screen, or menu → Install app.
- **Computer (Chrome / Edge):** the install icon in the address bar, or the Install button on the welcome screen.
- **iPhone / iPad (Safari, Edge and other browsers that offer it):** Share, then Add to Home Screen (the Share command can sit inside a menu first, depending on the iOS version). If you use it often, do this rather than keeping a
  normal tab: Safari deletes the stored data of websites you haven't opened for 7 days, but as far as is
  known not that of Home Screen apps.
  The status bar style of a Home Screen app is fixed when the icon is added: if an iPhone app stops short of the bottom edge of the screen (a dark strip under the tabs), delete the icon and add it again.

After the first visit it works with no connection.

## What it does

| | |
|---|---|
| Timeline | Lanes of strips; the yellow line is fixed and the timeline scrolls under it. Pinch to zoom (from a frame up to about ten minutes across the screen). Higher lanes draw on top. Hold a strip to lift it, then drag it in time or to another lane; it snaps to the edges of its neighbors on any layer. Drag the handles of the selected strip to trim; hold still for fine control. In edit mode, dragging a video or sound strip slips its content inside the strip; hold still on it first for fine control of the offset (ten times slower). Drag up or down on the timeline to zoom, sideways to seek (when more layers exist than fit, a drag moves the timeline freely: sideways seeks, up and down scrolls the layers); on a computer the middle bar also has zoom out and zoom in buttons after undo and redo when it has room for them, and the +, - and numpad +, - keys zoom around the yellow line. The line catches strip edges and every key of the picked strips; a caught key pops and a white outline grows off it. |
| Gaps | Tap empty space between strips to pick the gap (dark red), tap its trash can to remove it: everything after it moves earlier, and anything that would collide hops to the next free lane. |
| Tabs | With a clip selected: its tabs (Speed, Audio, Tools, Look, VFX, Text...) raise a drawer over the timeline (from the right edge in the beside layout), but only in edit mode; in select mode the tabs are the ones for nothing selected. With nothing selected (tap an empty lane, a gap or the space around the canvas): Add, Project, Settings, Export. A panel has no title and no × (the lit tab says what it is, and the room goes to its content): tap the lit tab again, tap outside it or press Esc to close it. |
| Middle bar | One fixed set of buttons, the same in every mode: Play / Pause (the biggest button, in front of the timeline corner), a capsule with Previous key, Key and Next key, Fit / Fill, Split, and a capsule with Undo and Redo (a third capsule with Zoom out and Zoom in joins them when the bar is wide or tall enough). The pressed button pulls its capsule towards its side (that end grows, the other end keeps its size). In the beside layout the same buttons, at the same sizes, stand in a column spread over the whole height (smaller together only when the screen is too short). The tab buttons below sit exactly under the first and the last button of the bar. The arrows jump to the first frame, every key and the last frame of the strip. With several strips picked the keys of all of them are one list and the diamond keys all of them. With nothing picked the arrows jump from strip to strip; on the first frame of a strip, Previous goes to the previous strip (and picks nothing), on the last frame Next goes to the next one. While you carry a strip (hold it, then move), the bar and the tabs slide away and four round places, Replace, Delete, Duplicate and Reset, appear on the preview (side by side at the bottom; in the beside layout in a column at its right edge) with one “Drag here” line (it shows the name of the place under your finger); the strip becomes a small card that follows your finger over them. Over Reset, Replace or Duplicate the card glides back to where the strip was picked up (Duplicate also shows the copy on the lane it lands on); over Delete it shrinks away; move off again and it is back under the finger. Let go over a place and it is done: Reset clears the picture settings, look, effects, sound settings, crop and every key (position, trim and speed stay); Replace opens the replace menu and puts the new source in every picked strip. With several strips picked they are carried together, and Reset, Replace, Duplicate and Delete work on all of them. Record and Paste are in the Add tab, Simplify timeline is in the Project tab. On a computer, resting the mouse on a button names it. The bar (and, with the preview above the timeline, the ruler) is also the pane divider: drag it after a few pixels, or flick it. |
| Empty lanes | Tap an empty lane that lies between used lanes to pick it (dark red), tap it again to take it out: the strips on its far side (further from lane 0) move one lane closer. Simplify timeline (Project tab) moves every strip as close to lane 0 as it can go without changing what covers what. |
| Time at the playhead | Settings: Seconds (0:03.50), Frames (the frame number), or Seconds + frame (0:03+12: minute 0, second 3, the 12th frame of that second, counted from 1, like Blender). |
| Export | Export video closes the sheet and stays in the editor: the middle bar becomes a progress bar with Cancel, the tabs are gone and the timeline and preview are read only. The sheet opens again with the files when it is done (or with what went wrong). While nothing that ends up in the video has changed since a finished export, the Export tab shows Save or share (Download on a computer) in place of Export video, with no second screen; change anything (even the file name) and it turns back into Export video. |
| Layout | The preview sits above the timeline in a window that is taller than wide, and beside it (the middle bar is then a column between them, and the tabs are a column on the right edge: a tab opens its drawer from the right, over the timeline) in a window that is wider than tall: a phone turned sideways, or a computer. The page follows the real orientation of the phone, and the full preview no longer turns the screen by itself. |
| Keyframes | In edit mode the middle bar has a first-frame button, a last-frame button and a diamond: tap the diamond to key the position, zoom, turn and crop at the yellow line (tap it on an existing key to remove it). Sliders (Look, VFX, Audio) have a diamond at their right end that keys that value. Keys are tied to the footage, so they follow the strip when it is moved, trimmed or sped up, and the value eases in and out between keys. Every animated value gets its own row in the selected strip, and the other lanes shrink to make room. Text outline thickness cannot be keyed. |
| Split | The Split button cuts the selected strip at the yellow line, or every strip under the line when nothing is selected. |
| Several strips | Hold on empty space in the timeline (a gap too) or on the preview, even outside the canvas, until the box appears, then drag it over strips to pick them. Tap strips to add or remove them, or hold and box again to add more. A box around the picked strips on screen scales and turns them as a group, and so do one or two fingers on the preview. Tabs shared by all of them stay; sound, speed and look changes reach all, and dragging one moves all. |
| Full preview | Drag or flick the ⇕ area at the end of the middle bar down until less than one lane shows and release: the preview fills the screen with Delete, Undo, Redo, Duplicate and Exit. Dragging it up shrinks the preview to nothing. |
| Speed | A snapping slider from 0.25× to 4×. The voice keeps its pitch, or follows the speed if you prefer. |
| Tools | Chroma key, for video and pictures: Off / On, tap the colour or Pick from picture (the clip shows raw while you pick, press on the colour to remove and let go to take it; a ring shows what is under the finger). Similarity: how far from the key colour still counts as background. Erode / offset: negative eats into the subject's edge, positive grows it. Feather: softens the edge. Spill: pulls the key colour's tint out of the subject's edge. Works in the preview and in the export. |
| VFX | Vignette, sharpness (-100 blurs, +100 sharpens), pixelate, emboss, color split and deepfry, per clip, for video, pictures, text and color (needs WebGL). Every effect starts at 0 and is skipped entirely until raised. |
| Look | Opacity, brightness, contrast, saturation, warmth and hue, per clip, for video and pictures (needs WebGL). |
| Place and crop | Drag, pinch and twist the clip on the preview, with snapping to the center, edges, quarter turns, "fits" and "fills"; up to 90% of it can leave the frame. Tap once for a transform box (scale, turn, crop); tapping the picture or any of the box's handles switches between select and edit mode, which helps when a small picture is covered by its own handles. |
| Text | Tap a text strip, then type in its Text tab (there is no typing on the picture); Tap the text again for edit mode: it is cropped like any picture. The Text tab also has Fit the text / Text box, seven alignment icons (left, center, right; justified with the last row left, center or right; justified including the last row), line and letter spacing. A text box is a fixed area: the words wrap into it from the top, the Size slider changes the letters, and in select mode the handles on the picture change the box (not the letters). What does not fit is cut off and the last row ends with “…”. Font has the fonts, then Fill and Outline side by side; the next text starts from the last style you used (a fitted text, not a box). |
| Adjustment layer | Add → Adjustment: a strip with no picture whose Look and VFX tabs change everything on the lanes below it. With nothing selected it spans the whole timeline, with one strip selected that strip's range, with several strips (gaps included) from the first start to the last end. |
| Sound | Several sound lanes (mp3, m4a, wav), and the sound of videos is mixed in. The Audio tab of a clip with sound has volume (0–400 %), reverb, echo, distortion and muffle (low-pass), each with a key diamond, made with Web Audio in the preview and again in the export's offline mix. Hold any Audio slider to hear the selected strips on their own, looped (strips one after another with the gaps left out, layered strips together), with all the settings; let go to stop. Tap a slider's name to reset it; a name turns yellow while its value is not the default. |
| Project | Ratio (five shapes: 9:16, 4:5, 1:1, 9:21 and 3:4 when the canvas is vertical; 16:9, 5:4, 1:1, 21:9 and 4:3 when it is horizontal), size (360p to 1080p by the short side) or an exact width x height with a button that swaps the two, Orientation (vertical / horizontal: turns the canvas and swaps every ratio for its mirror), From the selected strip (the size of the strip after its crop), Simplify timeline, the background color and Delete project. Sides are made even (123 becomes 124), the info button says why. Pick the canvas before adding anything: the empty canvas is drawn. |
| Export | MP4 (two switches side by side, Video and Audio: video off gives an .m4a sound-only file, audio off a silent video, and Export is greyed out when both are off; a sound-only export moves the yellow line along the timeline while the sound is read, like a video export shows its frames), 360p / 480p / 720p / 1080p, 24 / 30 / 60 fps, Low / Balanced / High presets or a bitrate on a log slider (0.25 to 16 Mbps, an average target), optional split into equal or fixed-length parts. Your last export settings are remembered. |
| Drag and drop | Drag files onto the editor, even into an empty project. Over a timeline lane, the lane lights up and the files follow one another on it; hold on the top or bottom lane to open more lanes. Over the preview area (the whole area, not just the canvas, and in full preview too) they land on the yellow line, each on its own layer. |
| Texture while scrolling (experimental) | Settings → Timeline texture while scrolling: None (default), Cells or Grid lines. A faint Voronoi pattern or grid that moves with the timeline while you zoom or scroll, to make the movement easier to follow; it fades out on release. |
| Status | The welcome screen says the app is under development. |
| Hold ring | Whenever holding does something (a strip is picked up, fine control on a slider or a handle, box select, multi-select on the preview) a ring appears above the finger after a short moment and fills while the finger stays still; it pops when the hold takes effect. It disappears by itself when the finger lifts, moves or is joined by another finger. Quick taps and drags never show it. |
| Tip on the empty canvas | While the project is empty the canvas shows a random one-line tip (like the tip of the day in LibreOffice); every time the project becomes empty again it shows another. The tips are in `src/tips.ts`. |
| Debug view (hidden) | The Debug view switch is not in Settings until you type `__debug__` as the file name in the Export tab (the name stays as it was and a toast says so; `__nodebug__` hides it again and turns the view off). |
| Reduce UI motion | Settings → Reduce UI motion: panels, buttons, strips and the tidy-placement glides jump straight to where they end up, with no sliding, fading or bouncing. Video playback is not changed. |
| Feedback | A capsule above your fingers names what you are doing. On Android, short vibrations confirm holds, double taps and snaps (Settings → Vibration; iPhone browsers have no vibration API). |
| Preview copies | Big videos get a small preview copy (Settings: Video preview quality, default 240p; Video preview frame rate 15, 30 or 60, default 30; Photo preview quality 240, 360 or 720, default 360). Both settings are used from the next start of the app, and every copy is made again then. While a copy is made, the video shows its first frame in grey with a light wave that keeps growing from the middle, and a note "generating preview NN%" that is as big as the picture and turns with it; it does not play until the copy is ready. Playing and moving pictures use the small copies; when the preview is paused and still for a moment, photos and videos are drawn from the full-size originals (video: one frame decoded from the original, at most 1920 px; only after the position has stayed put for a moment and at most two at a time, so a fast swipe cannot pile up decoders). Export always uses the originals. |
| Dropping files | Over a timeline lane, a yellow outline per file shows where it would land (it snaps to strip edges and the yellow line, like moving a strip); on release the first file starts there and the others follow, moving together to the next lane if anything is in the way. Over the preview, one outline per file is stacked on its own layer at the yellow line, and the timeline opens as many layers as needed until the finger leaves. Outlines are drawn 3 s long: the real length is only known after the files are read. |
| Keyboard | Ctrl+Z undo, Ctrl+Y or Ctrl+Shift+Z redo, Space play, S split, Ctrl+D duplicate, Ctrl+A select (press again: every strip, again: back to the strips under the yellow line), F full preview, Delete remove, Ctrl+V (Cmd+V) paste a copied picture, video, sound or text on current time. Hardware keyboards on tablets and phones send the same keys. A mouse drags and zooms the timeline like a finger. |

Your last project (with the original videos) is kept on the device until you delete it in the Timeline panel.

## Known limits

- It needs a browser with WebCodecs (Chrome / Edge / Android Chrome, Safari 16.4 or newer). Other browsers can't
  open or export videos. **Help** shows what your device supports.
- Sound needs audio decoding and encoding in the browser. Some browsers (older Safari versions in particular)
  lack them, and then exported videos have no sound. The export screen tells you when that happens.
- The codecs depend on the device. It uses H.264 + AAC when available and says so when it has to fall back.
- Exporting runs on the main thread: keep the screen on and the app open until it finishes. Long 1080p exports are slow on old phones.
- Each output part is held in memory while it is written, so very long parts at 1080p / 60 fps can run out of memory on low-end phones. Shorter parts help.
- A web app can't run while it is closed, so the saved project is never cleaned up automatically. Use Delete project in the Project tab.
- Big videos also get a small, light copy (144 to 360 px, set in Settings) made in the background, only for the on-screen preview. Export always reads your original file.
- At speeds other than 1× the preview plays the clip's sound from a separate, pre-rendered copy (a moment after you press play), because phones often mute video sound at unusual speeds.
- On iPhone the page can be closed by the system ("A problem repeatedly occurred") when memory runs out, for example with several big videos open at once; the app keeps the project, so reopen it. Keep few big videos in one project on old iPhones.
- On iPhone the preview volume may not follow the Volume slider (the browser limits it); the export always does. The lock screen may show a bare player while a preview plays; a web page cannot fully switch that off.
- The preview pauses briefly between two different source files. The exported video has no gap.

## Develop

```
npm install
npm run dev      # dev server (no offline cache in dev)
npm test         # unit tests: placement, rotation, splitting, bitrate, pitch-preserving speed
npm run build    # type-check + production build into dist/, including the service worker
```

Preact + TypeScript + Vite. Decoding and encoding use WebCodecs through [Mediabunny](https://mediabunny.dev) (MPL-2.0).
Pushes to `main` deploy to Firebase Hosting through `.github/workflows/firebase-hosting-merge.yml`.
The icon is `public/icons/icon.svg`; `node scripts/make-icons.cjs` redraws the PNG sizes (needs Playwright).

The export approach (WebCodecs, Mediabunny, canvas rendering) comes from the author's Win-Movie-Faker project.

## License

MIT. See [LICENSE](LICENSE).


## Import, recording, taps

- While strips are lifted, the middle bar and the tabs slide away: the timeline grows by the height of the tab bar downwards and by the same amount upwards (the room freed by the middle bar first, then the preview gives the rest, never below a fifth of the screen). Four round buttons appear on the preview, like Instagram's delete for a story: Replace, Delete, Duplicate and Reset (hold a strip over one and it grows, release to do it); dropping on the preview anywhere else stacks the strips on layers at the yellow line. In the beside layout the same happens sideways, and the four round buttons stand in a column.
- A fresh pile of files dragged from the Add tab still makes the timeline four fifths of the screen.

- **Add tab** (first tab with nothing selected): Media, Text, Color, Clipboard. One item is placed at once; several wait as a pile of thumbnails (videos already get their preview copies) that is dragged onto the timeline or the preview; the outline shows the landing place and a yellow line joins it to the finger on touch screens.
- **Tapping a strip**: 1st tap selects (the yellow line glides to it), 2nd tap goes into edit mode and zooms the strip to the middle of the timeline, 3rd tap goes back to select mode (the zoom stays). The picked picture in the preview toggles the mode in the same way, and picking a strip there zooms the timeline to it. When the yellow line leaves the picked strip, its box and tabs hide until the line is back on it. The button at the left of the middle bar is fit/fill, and in edit mode it resets the crop. Seeking never deselects. No double-tap gestures are used (slider names reset with one tap).
- **Dropping files from outside** (Files, Photos, another window): they are let go anywhere on the page and wait in the Add tab as a card, to be dragged to a place there.
- Pictures, colors and texts can be made longer to the left in edit mode; a finger at the edge of the timeline scrolls it while an edge, or the Add card, is dragged.
- **Volume** (Audio tab) goes from 0 to 400 %.
- While a video's preview copy is being made, the current frame is decoded at preview size (the copy pauses meanwhile), the last frame stays while seeking, and the moving light and note stay on top.

## Recording with the mic toggle
With nothing selected the button at the left of the middle bar is a mic. Tap: record at once while the timeline plays (playback is muted); tap again: stop. The middle bar shows Recording and the length of the take, the bottom bar the microphone level, and all other fingers are ignored meanwhile. Pause/Play pause and resume the same take; seeking ends it.

## Replace tab
Selecting a strip adds **Replace** as the first bottom tab: pick one media file, text, colour, clipboard item or a recording and it takes the place of the strip, keeping its position, length (where possible) and look.
