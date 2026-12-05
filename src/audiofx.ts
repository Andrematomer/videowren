import type { Afx } from './types.ts';

/** sound effects: one chain of Web Audio nodes, used live in the preview and again in the offline mix of the export */
export const NO_AFX: Afx = { reverb: 0, echo: 0, distortion: 0, muffle: 0 };
export const isAfx = (a?: Afx): a is Afx => !!a && (a.reverb > 0 || a.echo > 0 || a.distortion > 0 || a.muffle > 0);

const irs = new Map<number, AudioBuffer>();
/** a small room: noise that fades out over about two seconds (always the same noise, so preview and export match) */
function impulse(ctx: BaseAudioContext): AudioBuffer {
  const rate = ctx.sampleRate;
  let ir = irs.get(rate);
  if (ir) return ir;
  const len = Math.round(rate * 1.9);
  ir = ctx.createBuffer(2, len, rate);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    let seed = 12345 + c * 777;
    for (let i = 0; i < len; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const r = seed / 2147483648 - 1;
      d[i] = r * Math.pow(1 - i / len, 3.2);
    }
  }
  irs.set(rate, ir);
  return ir;
}

function curve(): Float32Array<ArrayBuffer> {
  const n = 2048;
  const out = new Float32Array(n);
  const norm = Math.tanh(3);
  for (let i = 0; i < n; i++) out[i] = Math.tanh((i / (n - 1) * 2 - 1) * 3) / norm;
  return out;
}

export interface AfxChain {
  /** changes the amounts; with `at` (seconds on an offline context) the change is a smooth ramp that ends there */
  set(a: Afx, at?: number): void;
}

/** connects input -> effects -> output; every stage is there, and stays silent at 0 */
export function connectAfx(ctx: BaseAudioContext, input: AudioNode, output: AudioNode, a: Afx): AfxChain {
  const dry = ctx.createGain();
  const drive = ctx.createGain();
  const dist = ctx.createWaveShaper();
  dist.curve = curve();
  dist.oversample = '2x';
  const distWet = ctx.createGain();
  const distDry = ctx.createGain();
  const pre = ctx.createGain();
  const low = ctx.createBiquadFilter();
  low.type = 'lowpass';
  low.Q.value = 0.6;
  const sum = ctx.createGain();
  const room = ctx.createConvolver();
  room.buffer = impulse(ctx);
  const roomWet = ctx.createGain();
  const delay = ctx.createDelay(1);
  delay.delayTime.value = 0.32;
  const back = ctx.createGain();
  back.gain.value = 0.42;
  const echoWet = ctx.createGain();

  input.connect(distDry).connect(pre);
  input.connect(drive).connect(dist).connect(distWet).connect(pre);
  pre.connect(low);
  low.connect(dry).connect(sum);
  low.connect(room).connect(roomWet).connect(sum);
  low.connect(delay);
  delay.connect(back).connect(delay);
  delay.connect(echoWet).connect(sum);
  sum.connect(output);

  const set = (v: Afx, at?: number) => {
    const t = ctx.currentTime;
    const ease = (p: AudioParam, x: number) => {
      if (at !== undefined) p.linearRampToValueAtTime(x, at);
      else if (ctx instanceof OfflineAudioContext) p.value = x;
      else p.setTargetAtTime(x, t, 0.02);
    };
    ease(drive.gain, 1 + v.distortion * 7);
    ease(distDry.gain, 1 - v.distortion);
    ease(distWet.gain, v.distortion * 0.3);
    ease(low.frequency, 20000 * Math.pow(500 / 20000, v.muffle));
    ease(dry.gain, 1 - v.reverb * 0.3);
    ease(roomWet.gain, v.reverb * 1.3);
    ease(echoWet.gain, v.echo * 0.9);
  };
  set(a);
  return { set };
}
