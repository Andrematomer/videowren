/** one-line hints shown on the empty canvas, like the tip of the day in LibreOffice; a new one each time the project becomes empty */
export const TIPS: string[] = [
  'Hold your thumb still on a slider, then slide: fine control moves it in small steps for exact values.',
  'Tap the name of a slider to put it back to where it started.',
  'Pinch and twist a picture on the preview with two fingers: it moves, zooms and turns together, and snaps to the middle, the edges and quarter turns.',
  'Hold a strip on the timeline to pick it up, then drag it to another lane or another time.',
  'Hold an empty spot of the timeline, then drag a box over strips to select many at once.',
  'Pinch the timeline to zoom from a whole video down to a single frame.',
  'Split cuts the selected strip at the yellow line. With nothing selected it cuts every strip under the line.',
  'Pick the shape of the canvas in the Project tab before you add anything: the empty canvas is drawn so you can see it.',
  'Tap the lit tab again, or tap outside the panel, to close it.',
  'Simplify timeline in the Project tab moves every strip to the lowest free lane it fits in.',
  'Chroma key is in the Tools tab: tap Pick from picture, then touch the colour to remove.',
  'Undo and Redo are in the middle bar, next to Split.',
  'Drag a video, picture or sound file from your computer onto the editor to add it.',
  'Everything stays on this device. Nothing is uploaded and there is no account.',
  'The Look tab has the colour sliders. The VFX tab has the effects.',
  'The Speed tab plays a strip faster or slower. The sound follows.',
  'In the Text tab, Fit the text sizes the box to the words. Text box keeps the box and cuts what does not fit.',
  'Carry a strip to the top or bottom lane and hold it there to open more lanes.',
  'Settings has Reduce UI motion if you like the app calmer.',
  'When an export is finished and nothing changed, the Export tab offers Save or share right away.',
];

let last = -1;
/** a random tip, never the same one twice in a row */
export function pickTip(): string {
  let i = Math.floor(Math.random() * TIPS.length);
  if (i === last) i = (i + 1) % TIPS.length;
  last = i;
  return TIPS[i]!;
}
