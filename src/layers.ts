import { drawFrame, type DrawOptions } from './geometry.ts';
import type { ChromaKey, Clip, Fx, Grade } from './types.ts';

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export const NO_GRADE: Grade = { brightness: 0, contrast: 0, saturation: 0, warmth: 0, hue: 0 };

export const isGraded = (g?: Grade): g is Grade => !!g && (g.brightness !== 0 || g.contrast !== 0 || g.saturation !== 0 || g.warmth !== 0 || (g.hue ?? 0) !== 0);

/** the colour of a key as the two chroma numbers (Cb, Cr) of the shader's colour plane */
export function keyChroma(hex: string): [number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  const v = m ? parseInt(m[1]!, 16) : 0x00b140;
  const r = ((v >> 16) & 255) / 255;
  const g = ((v >> 8) & 255) / 255;
  const b = (v & 255) / 255;
  return [-0.168736 * r - 0.331264 * g + 0.5 * b, 0.5 * r - 0.418688 * g - 0.081312 * b];
}
export const NO_FX: Fx = { vignette: 0, sharpness: 0, pixelate: 0, chroma: 0, emboss: 0, deepfry: 0 };

/** the blur of a full -100 on the Sharpness slider (it was the 25 of the old Blur slider) */
const BLUR_AT_MIN = 0.25;

/** true when at least one effect is on: with all of them at 0 the picture never goes through the shader for effects */
export const isFx = (f?: Fx): f is Fx => !!f && (f.vignette !== 0 || f.sharpness !== 0 || f.pixelate > 0 || f.chroma !== 0 || f.emboss !== 0 || f.deepfry > 0);

/** Pure per-pixel colour maths (the same as the shader), rgb 0..1. Used by tests. */
export function gradePixel(rgb: [number, number, number], g: Grade): [number, number, number] {
  let [r, gr, b] = rgb;
  r += g.brightness * 0.5 + g.warmth * 0.12;
  gr += g.brightness * 0.5;
  b += g.brightness * 0.5 - g.warmth * 0.12;
  const k = 1 + g.contrast;
  r = (r - 0.5) * k + 0.5;
  gr = (gr - 0.5) * k + 0.5;
  b = (b - 0.5) * k + 0.5;
  const y = 0.2126 * r + 0.7152 * gr + 0.0722 * b;
  const s = 1 + g.saturation;
  const cl = (x: number) => Math.min(1, Math.max(0, x));
  const sat: [number, number, number] = [cl(y + (r - y) * s), cl(y + (gr - y) * s), cl(y + (b - y) * s)];
  const h = (g.hue ?? 0) * Math.PI;
  if (h === 0) return sat;
  const c = Math.cos(h);
  const sn = Math.sin(h);
  const [R, G, B] = sat;
  return [
    cl((0.213 + 0.787 * c - 0.213 * sn) * R + (0.715 - 0.715 * c - 0.715 * sn) * G + (0.072 - 0.072 * c + 0.928 * sn) * B),
    cl((0.213 - 0.213 * c + 0.143 * sn) * R + (0.715 + 0.285 * c + 0.14 * sn) * G + (0.072 - 0.072 * c - 0.283 * sn) * B),
    cl((0.213 - 0.213 * c - 0.787 * sn) * R + (0.715 - 0.715 * c + 0.715 * sn) * G + (0.072 + 0.928 * c + 0.072 * sn) * B),
  ];
}

const VERT = `attribute vec2 p;varying vec2 uv;void main(){uv=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}`;
const FRAG = `precision mediump float;varying vec2 uv;uniform sampler2D tex;uniform vec4 g;uniform vec4 e1;uniform vec4 e2;uniform vec4 cr;uniform vec2 px;uniform float rings;uniform float pv;uniform vec4 ck;uniform vec3 ck2;
const vec3 W=vec3(.2126,.7152,.0722);
vec4 S(vec2 p){return texture2D(tex,p);}
vec2 CC(vec3 c){return vec2(-.168736*c.r-.331264*c.g+.5*c.b,.5*c.r-.418688*c.g-.081312*c.b);}
float KA(vec2 p){vec4 s=S(p);vec3 u=s.a>0.?s.rgb/s.a:s.rgb;float d=distance(CC(u),ck2.xy);return smoothstep(ck.y,ck.y+.07,d);}
vec4 B(vec2 p,float r){vec4 s=S(p);float n=1.;vec2 k=vec2(1.,px.y/px.x);
for(int j=0;j<8;j++){if(float(j)>=rings)break;float rr=r*float(j+1)/rings;float off=float(j)*.4;
for(int i=0;i<8;i++){float a=float(i)*.785398+off;s+=S(p+vec2(cos(a),sin(a))*k*rr);n+=1.;}}
return s/n;}
vec4 T(vec2 q){return e1.y>0.?B(q,e1.y*.06):S(q);}
void main(){
vec2 k=vec2(1.,px.y/px.x);
vec2 p=uv;
if(e1.z>0.){float n=mix(1100.,150.,e1.z);vec2 cells=vec2(n,n*px.x/px.y);p=(floor(p*cells)+.5)/cells;}
if(e2.x>0.){float n=mix(220.,10.,sqrt(e2.x));vec2 cells=vec2(n,n*px.x/px.y);p=(floor(p*cells)+.5)/cells;}
vec4 c;
if(e2.y!=0.){vec2 o=e2.y>0.?vec2(e2.y*.12,0.):vec2(0.,-e2.y*.12*k.y);vec4 a=T(p+o);vec4 m=T(p);vec4 d=T(p-o);c=vec4(a.r,m.g,d.b,m.a);}else c=T(p);
if(e1.w>0.||e1.z>0.){vec2 so=vec2(.0022)*k;if(e1.z>0.&&pv>0.)so=max(vec2(.0022),vec2(1.5)*px.x)*k;vec4 bl=(S(p+vec2(so.x,0.))+S(p-vec2(so.x,0.))+S(p+vec2(0.,so.y))+S(p-vec2(0.,so.y)))*.25;c.rgb+=(c.rgb-bl.rgb)*(e1.w*7.+e1.z*3.*(1.+pv*.9));}
c.rgb=clamp(c.rgb,0.,c.a);
vec3 r=c.a>0.0?c.rgb/c.a:c.rgb;
r+=vec3(g.x*.5+g.w*.12,g.x*.5,g.x*.5-g.w*.12);
r=(r-.5)*(1.+g.y)+.5;
float y=dot(r,W);
r=clamp(vec3(y)+(r-vec3(y))*(1.+g.z),0.,1.);
if(e1.z>0.){r=clamp((r-.5)*(1.+e1.z*1.5)+.5,0.,1.);float y2=dot(r,W);r=clamp(vec3(y2)+(r-vec3(y2))*(1.+e1.z*3.5),0.,1.);float lv=mix(255.,9.,e1.z*e1.z);r=floor(r*lv+.5)/lv;
if(pv>0.){vec2 bc=floor(uv*vec2(135.,135.*px.x/px.y));float hb=fract(sin(dot(bc,vec2(12.9898,78.233)))*43758.5453);float gn=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);r=clamp(r+vec3((hb-.5)*.11+(gn-.5)*.09)*e1.z,0.,1.);}}
if(e2.w!=0.){float ha=e2.w*3.14159265;float hc=cos(ha);float hs=sin(ha);mat3 hm=mat3(.213+.787*hc-.213*hs,.213-.213*hc+.143*hs,.213-.213*hc-.787*hs,.715-.715*hc-.715*hs,.715+.285*hc+.14*hs,.715-.715*hc+.715*hs,.072-.072*hc+.928*hs,.072-.072*hc-.283*hs,.072+.928*hc+.072*hs);r=clamp(hm*r,0.,1.);}
if(e2.z!=0.){vec2 eo=vec2(.0022)*k;float sg=e2.z>0.?1.:-1.;float am=abs(e2.z);float emb=(dot(S(p-eo).rgb,W)-dot(S(p+eo).rgb,W))*sg;float ye=dot(r,W);r=clamp(vec3(ye)+(r-vec3(ye))*(1.+am*1.8),0.,1.);r=clamp(mix(r,vec3(.5),am*.55)+vec3(emb*am*3.),0.,1.);}
if(e1.x!=0.){vec2 vu=(uv-cr.xy)/max(vec2(1.-cr.x-cr.z,1.-cr.y-cr.w),vec2(.001));float m=smoothstep(.2,1.,distance(vu,vec2(.5))*1.4142)*abs(e1.x)*.95;r=e1.x>0.?r*(1.-m):mix(r,vec3(1.),m);}
if(ck.x>0.){
float ka=KA(p);
float off=ck.z;float fe=ck.w;
float rr=max(abs(off)*.006,fe*.012);
if(rr>0.){float sum=ka;float n=1.;
for(int j=0;j<2;j++){float rj=rr*float(j+1)*.5;float o2=float(j)*.4;
for(int i=0;i<8;i++){float a=float(i)*.785398+o2;sum+=KA(p+vec2(cos(a),sin(a))*k*rj);n+=1.;}}
float b=sum/n;float t=.5+off*.45;float w=.03+fe*.42;
ka=smoothstep(t-w,t+w,b);}
float kl=length(ck2.xy);
if(kl>.001&&ck2.z>0.){float y2=dot(r,vec3(.299,.587,.114));vec2 cc=CC(r);vec2 un=ck2.xy/kl;cc-=max(0.,dot(cc,un))*un*ck2.z;
r=clamp(vec3(y2+1.402*cc.y,y2-.344136*cc.x-.714136*cc.y,y2+1.772*cc.x),0.,1.);}
c.a*=ka;}
gl_FragColor=vec4(r*c.a,c.a);}`;

interface Gl {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  gl: WebGLRenderingContext;
  tex: WebGLTexture;
  loc: WebGLUniformLocation;
  e1: WebGLUniformLocation;
  e2: WebGLUniformLocation;
  cr: WebGLUniformLocation;
  px: WebGLUniformLocation;
  rings: WebGLUniformLocation;
  pv: WebGLUniformLocation;
  ck: WebGLUniformLocation;
  ck2: WebGLUniformLocation;
}

let shared: Gl | null | undefined;

function setup(): Gl | null {
  if (shared !== undefined) return shared;
  shared = null;
  try {
    const canvas: HTMLCanvasElement | OffscreenCanvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(2, 2) : document.createElement('canvas');
    const gl = (canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false }) as WebGLRenderingContext | null) ?? null;
    if (!gl) return null;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader');
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    shared = { canvas, gl, tex, loc: gl.getUniformLocation(prog, 'g')!, e1: gl.getUniformLocation(prog, 'e1')!, e2: gl.getUniformLocation(prog, 'e2')!, cr: gl.getUniformLocation(prog, 'cr')!, px: gl.getUniformLocation(prog, 'px')!, rings: gl.getUniformLocation(prog, 'rings')!, pv: gl.getUniformLocation(prog, 'pv')!, ck: gl.getUniformLocation(prog, 'ck')!, ck2: gl.getUniformLocation(prog, 'ck2')! };
  } catch {
    shared = null;
  }
  return shared;
}

const MAX_SIDE = 3840;

/** Runs the picture through the grading shader. Returns the shared graded canvas (use it at once), or null when WebGL is missing. */
function grade(src: CanvasImageSource, w: number, h: number, g: Grade, fx: Fx, hq: boolean, crop?: Clip['crop'], keying?: ChromaKey, again = true): { img: CanvasImageSource; w: number; h: number } | null {
  const s = setup();
  if (!s) return null;
  // iOS takes the graphics context away when a heavy shader (every effect at once) runs too long, and never gives it back: everything drawn through it
  // stays blank until the app restarts. A lost context is dropped here and a new one is made.
  if (s.gl.isContextLost()) {
    shared = undefined;
    return again ? grade(src, w, h, g, fx, hq, crop, keying, false) : null;
  }
  const n = (v: number | undefined): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const k = Math.min(1, MAX_SIDE / Math.max(w, h));
  const gw = Math.max(2, Math.round(w * k));
  const gh = Math.max(2, Math.round(h * k));
  try {
    if (s.canvas.width !== gw || s.canvas.height !== gh) {
      s.canvas.width = gw;
      s.canvas.height = gh;
    }
    const gl = s.gl;
    gl.viewport(0, 0, gw, gh);
    gl.bindTexture(gl.TEXTURE_2D, s.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src as TexImageSource);
    gl.uniform4f(s.loc, n(g.brightness), n(g.contrast), n(g.saturation), n(g.warmth));
    const blur = fx.sharpness < 0 ? -fx.sharpness * BLUR_AT_MIN : 0;
    gl.uniform4f(s.e1, n(fx.vignette), n(blur), n(fx.deepfry), fx.sharpness > 0 ? n(fx.sharpness) : 0);
    gl.uniform4f(s.e2, n(fx.pixelate), n(fx.chroma), n(fx.emboss), n(g.hue));
    // the vignette is measured on the part that stays after cropping, so a crop never cuts it away
    gl.uniform4f(s.cr, crop?.l ?? 0, crop?.t ?? 0, crop?.r ?? 0, crop?.b ?? 0);
    // the preview blurs with few samples to stay fast; the export uses 2x (light blur) to 4x (strong blur) as many
    gl.uniform1f(s.rings, hq ? Math.round(2 * (2 + 2 * blur)) : 2);
    gl.uniform2f(s.px, 1 / gw, 1 / gh);
    // the preview is drawn small, which smooths away the crunch of the deep fry: it gets coarser, noisier steps to look like the final picture
    gl.uniform1f(s.pv, hq ? 0 : 1);
    if (keying) {
      const [cb, cr] = keyChroma(keying.color);
      // similarity 0..1 is a distance in the colour plane of 0..0.45
      gl.uniform4f(s.ck, 1, n(keying.similarity) * 0.45, n(keying.offset), n(keying.feather));
      gl.uniform3f(s.ck2, cb, cr, n(keying.spill));
    } else gl.uniform4f(s.ck, 0, 0, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (gl.isContextLost()) {
      shared = undefined;
      return again ? grade(src, w, h, g, fx, hq, crop, keying, false) : null;
    }
    return { img: s.canvas as CanvasImageSource, w: gw, h: gh };
  } catch {
    return null;
  }
}

export interface LayerLook {
  opacity?: number;
  grade?: Grade;
  fx?: Fx;
  /** export quality: more blur samples */
  hq?: boolean;
  crop?: Clip['crop'];
  keying?: ChromaKey;
}

let snapCanvas: HTMLCanvasElement | OffscreenCanvas | null = null;

/** An adjustment layer: everything drawn so far goes through the look and effects of the clip, and is mixed back in by its opacity. */
export function applyAdjustment(ctx: Ctx2D, w: number, h: number, look: LayerLook): void {
  if (!isGraded(look.grade) && !isFx(look.fx)) return;
  if (!snapCanvas) snapCanvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : document.createElement('canvas');
  if (snapCanvas.width !== w || snapCanvas.height !== h) {
    snapCanvas.width = w;
    snapCanvas.height = h;
  }
  const sc = snapCanvas.getContext('2d') as Ctx2D;
  sc.setTransform(1, 0, 0, 1, 0, 0);
  sc.clearRect(0, 0, w, h);
  sc.drawImage(ctx.canvas as CanvasImageSource, 0, 0, w, h);
  drawLayer(ctx, snapCanvas as CanvasImageSource, w, h, { opacity: look.opacity, grade: look.grade, fx: look.fx, hq: look.hq }, { outW: w, outH: h, view: { x: 0, y: 0, zoom: 1, rot: 0 }, keepBackground: true });
}

/** Draws one clip's picture with its own opacity, colour grade and crop on top of what is on the canvas. */
export function drawLayer(ctx: Ctx2D, src: CanvasImageSource, sw: number, sh: number, look: LayerLook, o: DrawOptions): void {
  const opts: DrawOptions = { ...o, alpha: look.opacity ?? 1, crop: look.crop };
  // the shader runs only when a grade or an effect is set; effects at 0 cost nothing
  if (isGraded(look.grade) || isFx(look.fx) || look.keying) {
    const r = grade(src, sw, sh, look.grade ?? NO_GRADE, look.fx ?? NO_FX, !!look.hq, look.crop, look.keying);
    if (r) {
      drawFrame(ctx, r.img, sw, sh, { ...opts, srcW: r.w, srcH: r.h });
      return;
    }
  }
  drawFrame(ctx, src, sw, sh, opts);
}
