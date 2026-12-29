/** How a clip sits on the canvas. x/y: picture center offset in canvas widths/heights, zoom 1 = whole picture fits, rot in degrees. */
export interface View {
  x: number;
  y: number;
  zoom: number;
  rot: number;
}

export interface MediaInfo {
  id: string;
  name: string;
  /** seconds */
  duration: number;
  /** display size in pixels (after the file's own rotation metadata) */
  width: number;
  height: number;
  hasAudio: boolean;
  /** missing = video */
  kind?: 'video' | 'image' | 'audio';
  /** set when the picture is a piece of text made in the app */
  text?: string;
  textColor?: string;
  textFont?: string;
  /** outline around the text: color and thickness (0 = none) */
  textOutline?: string;
  textWidth?: number;
  /** how many bitmap pixels one unit of the 120 px font takes (text is drawn larger so it stays sharp when scaled up) */
  textScale?: number;
  /** how the text is laid out: missing = the picture fits the words (centred); a box is a fixed area that wraps the words and trims what does not fit */
  textLayout?: TextLayout;
  /** where the ink of the text is inside its picture (fractions from each side), so the transform box can hug it */
  textBox?: { l: number; t: number; r: number; b: number };
  /** set when the picture is a plain color (an "empty" clip) */
  solid?: string;
  /** an adjustment layer: no picture of its own, its look and effects change everything on the lanes below it */
  adjust?: boolean;
}

/** Layout of a text. Sizes are in font units (the font is 120 units high unless `size` says otherwise). */
export interface TextLayout {
  /** a fixed text box (the area the words are wrapped into); missing = the picture fits the words */
  box?: { w: number; h: number };
  /** font size in units (120 by default); in a text box this is the size of the letters, the handles change the box */
  size?: number;
  /** justify-left/center/right: every row stretched except the last of each paragraph, which sits left/center/right; justify-all stretches that one too ('justify' = justify-left, older projects) */
  align?: 'left' | 'center' | 'right' | 'justify' | 'justify-left' | 'justify-center' | 'justify-right' | 'justify-all';
  /** line spacing, 1 = the usual */
  line?: number;
  /** extra space between letters, in units */
  letter?: number;
}

export interface Grade {
  brightness: number;
  contrast: number;
  saturation: number;
  warmth: number;
  /** turn of the colors around the color wheel, -1..1 = -180..180 degrees (missing = 0) */
  hue?: number;
}

/** picture effects, 0 = off (and not computed at all); vignette, emboss and color split run -1..1 (the sign flips the light, or the split to the other axis), the others 0..1 */
export interface Fx {
  vignette: number;
  /** -1 (blurred) .. 1 (sharp); 0 is as shot */
  sharpness: number;
  pixelate: number;
  chroma: number;
  emboss: number;
  /** 0..1: oversaturated, crunchy, blocky */
  deepfry: number;
}

/** sound effects, each 0..1 with 0 = off */
export interface Afx {
  reverb: number;
  echo: number;
  distortion: number;
  /** a low-pass filter: the higher, the more dull and far away the sound */
  muffle: number;
}

/** chroma key: the picture's pixels that look like `color` become see-through, so the strips on lower lanes show through them */
export interface ChromaKey {
  /** the colour to remove, '#rrggbb' */
  color: string;
  /** 0..1: how far from the colour a pixel can be and still go (more = more goes) */
  similarity: number;
  /** -1..1: above 0 the kept picture is eaten away at its edge, below 0 it spreads out over the removed part */
  offset: number;
  /** 0..1: softness of the edge */
  feather: number;
  /** 0..1: how much of the colour that bounced onto the kept picture (the green glow at the edges) is taken out */
  spill: number;
}

export interface Crop {
  l: number;
  t: number;
  r: number;
  b: number;
}

/** one animated number: `t` is a time in the source file (seconds), so the key stays on its moment when the strip is moved, trimmed or sped up */
export interface Key {
  t: number;
  v: number;
}
/** placement and crop saved together */
export interface XfKey {
  t: number;
  view: View;
  crop: Crop;
}
export type KeyName = 'volume' | 'opacity' | 'brightness' | 'contrast' | 'saturation' | 'warmth' | 'hue' | 'vignette' | 'sharpness' | 'pixelate' | 'chroma' | 'emboss' | 'deepfry' | 'reverb' | 'echo' | 'distortion' | 'muffle';
/** the keyframes of a clip: between keys values ease in and out; before the first and after the last key they hold */
export interface Keys {
  xf?: XfKey[];
  p?: Partial<Record<KeyName, Key[]>>;
}

/** what the stabilizer measured on a video (the file itself is never changed): how the camera moved, sample by sample */
export interface Stabilizer {
  /** the part of the source file that was analysed (seconds) */
  from: number;
  to: number;
  /** when each sample was taken (seconds in the source file, rising) */
  t: number[];
  /** the camera path at every sample, 4 numbers each: sideways and up/down (in picture widths), turn (radians), zoom (natural log) */
  p: number[];
  /** 0..1: how much of the shake is taken out; 1 is a tripod */
  strength: number;
}

/** a correction for one frame, applied about the middle of the picture: moves in picture widths, turns, then zooms */
export interface StabPose {
  x: number;
  y: number;
  rot: number;
  s: number;
}

export interface Clip {
  id: string;
  mediaId: string;
  /** trim in/out, seconds in the source file */
  start: number;
  end: number;
  /** playback speed, 1 = normal */
  speed: number;
  view: View;
  /** 0..1, 0 = muted */
  volume: number;
  keepPitch: boolean;
  /** when the clip starts on the timeline, seconds */
  at: number;
  /** 0..1, how see-through the clip is (missing = 1) */
  opacity?: number;
  /** color grading, each -1..1 with 0 = unchanged */
  grade?: Grade;
  /** effects (missing = none) */
  fx?: Fx;
  /** sound effects (missing = none) */
  afx?: Afx;
  /** the part of each side that is cut off, 0..1 of the picture's size */
  crop?: Crop;
  /** chroma key (missing = off); videos and pictures only */
  keying?: ChromaKey;
  /** stabilizer (missing = not analysed); videos only */
  stab?: Stabilizer;
  /** animated values (missing = nothing is animated) */
  keys?: Keys;
  /** lane: higher lanes are drawn on top; audio clips live on lane -1 and below */
  track: number;
}

export type AspectChoice = '9:16' | '4:5' | '1:1' | '5:4' | '16:9' | '9:21' | '3:4' | '21:9' | '4:3';

export interface ExportSettings {
  aspect: AspectChoice;
  /** length of the shorter output side in pixels */
  resolution: 360 | 480 | 720 | 1080;
  /** an exact size in pixels instead of ratio + resolution; null = use those */
  custom?: { w: number; h: number } | null;
  /** frames per second, 1 to 60 */
  fps: number;
  quality: 'small' | 'medium' | 'high';
  /** target video bitrate in Mbps; null = pick from the quality preset */
  bitrateMbps: number | null;
  /** max seconds per output file, null = one single file */
  splitSeconds: number | null;
  /** true: make all parts the same length (all <= splitSeconds) */
  equalParts: boolean;
  /** canvas color behind all layers */
  background: string;
  /** put the picture / the sound in the exported file (both off = nothing to export; picture off = an audio file) */
  video?: boolean;
  audio?: boolean;
}

export interface Project {
  version: 1;
  name: string;
  clips: Clip[];
  media: Record<string, MediaInfo>;
  settings: ExportSettings;
  updated: number;
}

export const DEFAULT_SETTINGS: ExportSettings = {
  aspect: '9:16',
  resolution: 1080,
  custom: null,
  fps: 30,
  quality: 'medium',
  bitrateMbps: null,
  splitSeconds: null,
  equalParts: false,
  background: '#000000',
};

export function emptyProject(): Project {
  return {
    version: 1,
    name: 'My video',
    clips: [],
    media: {},
    settings: { ...DEFAULT_SETTINGS },
    updated: Date.now(),
  };
}
