// The editor's picture: the base copy (OmaRAW's render of the frame's start, no
// geometry) developed again in WebGL with the photographer's edit. Each control is
// drawn with a model of the OmaRAW module it moves (src/site/edit.ts, toOmaraw), so the
// preview and the agent's render from the RAF agree; model.ts holds the constants
// fitted to OmaRAW renders.
//
// Two passes. Tone: base → the developed picture at the base's size (white balance,
// exposure, tone zones, clarity, texture, dehaze, contrast, colour, film table).
// Frame: the developed picture → the output (turn, horizon, crop, vignette, grain).
// The histogram is read from a small copy of the output.

import { CURVE, curveAt, toOmaraw, type Base, type Edit, type Values } from "../../../../src/site/edit";
import { MODEL } from "./model";
import { BLUR_FS, FRAME_FS, HALO_FS, TONE_FS, VS } from "./shaders";

export interface Lut {
  size: number;
  image: HTMLImageElement | ImageBitmap;
}

export interface Histogram {
  r: Uint32Array;
  g: Uint32Array;
  b: Uint32Array;
  /** share of pixels clipped to black and to white in any channel */
  lo: number;
  hi: number;
}

type Uniforms = Record<string, WebGLUniformLocation | null>;

function compile(gl: WebGL2RenderingContext, fs: string): { p: WebGLProgram; u: Uniforms } {
  const make = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
    return s;
  };
  const p = gl.createProgram()!;
  gl.attachShader(p, make(gl.VERTEX_SHADER, VS));
  gl.attachShader(p, make(gl.FRAGMENT_SHADER, fs));
  gl.bindAttribLocation(p, 0, "pos");
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? "link");
  const u: Uniforms = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const name = gl.getActiveUniform(p, i)!.name.replace(/\[0\]$/, "");
    u[name] = gl.getUniformLocation(p, name);
  }
  return { p, u };
}

function texture(gl: WebGL2RenderingContext, src: TexImageSource | null, w = 0, h = 0, filter: number = gl.LINEAR): WebGLTexture {
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  if (src) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
  else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  return t;
}

/** A blurred copy of the picture for clarity, texture and dehaze: the browser's own blur on a small canvas. */
function blurred(img: CanvasImageSource, w: number, h: number, div: number, px: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.max(4, Math.round(w / div));
  c.height = Math.max(4, Math.round(h / div));
  const x = c.getContext("2d")!;
  x.filter = `blur(${px}px)`;
  // draw a little larger so the blur does not darken the edges
  x.drawImage(img, -2 * px, -2 * px, c.width + 4 * px, c.height + 4 * px);
  return c;
}

/**
 * The light of the air, as hazeremoval finds it: among the 5 % of the frame whose darkest
 * channel is the lightest, the mean of the brightest 5 %. In the scene light of the base.
 */
function ambient(img: HTMLImageElement | ImageBitmap, p: number): { light: [number, number, number]; level: number } {
  const k = 240 / Math.max(img.width, img.height), w = Math.max(4, Math.round(img.width * k)), h = Math.max(4, Math.round(img.height * k));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const x = c.getContext("2d", { willReadFrequently: true })!;
  x.drawImage(img, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data;
  const g = MODEL.grey, kp = g * Math.pow((1 - g) / g, 1 / p);
  const table = Float32Array.from({ length: 256 }, (_, i) => {
    const s = i / 255, y = Math.min(0.996, Math.max(1e-5, s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)));
    return kp * Math.pow(y / (1 - y), 1 / p);
  });
  const px = Array.from({ length: w * h }, (_, i) => [table[d[i * 4]], table[d[i * 4 + 1]], table[d[i * 4 + 2]]] as [number, number, number]);
  const dark = px.map((_, i) => {
    let m = Infinity;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const X = (i % w) + a, Y = Math.floor(i / w) + b;
      if (X >= 0 && Y >= 0 && X < w && Y < h) m = Math.min(m, ...px[Y * w + X]);
    }
    return m;
  });
  const level = [...dark].sort((a, b) => a - b)[Math.floor(dark.length * 0.95)];
  const hazy = px.filter((_, i) => dark[i] >= level).sort((a, b) => b[0] + b[1] + b[2] - a[0] - a[1] - a[2]);
  const top = hazy.slice(0, Math.max(1, Math.round(hazy.length * 0.05)));
  const light = [0, 1, 2].map((i) => Math.max(1e-4, top.reduce((s, q) => s + q[i], 0) / top.length)) as [number, number, number];
  return { light, level };
}

/** White of a black body or daylight at `k` Kelvin in linear sRGB, green at 1. */
export function whiteOf(k: number): [number, number, number] {
  const t = Math.min(Math.max(k, 1667), 25000);
  // CIE daylight locus above 4000 K, Planck (Kim et al.) below
  let x: number;
  if (t >= 4000) x = t <= 7000 ? -4.607e9 / t ** 3 + 2.9678e6 / t ** 2 + 0.09911e3 / t + 0.244063 : -2.0064e9 / t ** 3 + 1.9018e6 / t ** 2 + 0.24748e3 / t + 0.23704;
  else x = -0.2661239e9 / t ** 3 - 0.2343589e6 / t ** 2 + 0.8776956e3 / t + 0.17991;
  const y =
    t >= 4000 ? -3 * x * x + 2.87 * x - 0.275
    : t >= 2222 ? -0.9549476 * x ** 3 - 1.37418593 * x * x + 2.09137015 * x - 0.16748867
    : -1.1063814 * x ** 3 - 1.3481102 * x * x + 2.18555832 * x - 0.20219683;
  const X = x / y, Z = (1 - x - y) / y;
  const r = 3.2406 * X - 1.5372 - 0.4986 * Z;
  const g = -0.9689 * X + 1.8758 + 0.0415 * Z;
  const b = 0.0557 * X - 0.204 + 1.057 * Z;
  return [r / g, 1, b / g];
}

/** The gains that move the white balance from the start's to the edit's, as OmaRAW's colour calibration would. */
export function wbGains(from: number, to: number, tintFrom: number, tintTo: number): [number, number, number] {
  const a = whiteOf(from), b = whiteOf(to);
  const g = Math.pow(2, -(tintTo - tintFrom) * MODEL.tint);
  const k = Math.pow(MODEL.temp, 1);
  const lim = (v: number) => Math.min(4, Math.max(0.25, v));
  const gains: [number, number, number] = [lim(Math.pow(a[0] / b[0], k)), g, lim(Math.pow(a[2] / b[2], k))];
  // keep the luminance where it was
  const y = 0.2126 * gains[0] + 0.7152 * gains[1] + 0.0722 * gains[2];
  return [gains[0] / y, gains[1] / y, gains[2] / y];
}

/** The calibration's 3×3 in Rec. 2020 (column-major): each slider bends the identity by its measured matrix. */
export function primariesMatrix(p: Values["primaries"]): Float32Array {
  let m = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const mul = (a: number[], b: number[]) => a.map((_, i) => [0, 1, 2].reduce((s, k) => s + a[Math.floor(i / 3) * 3 + k] * b[k * 3 + (i % 3)], 0));
  p?.forEach(([hue, purity], c) => {
    for (const [amount, d] of [[hue / 0.17, MODEL.primHue[c]], [Math.log2(purity) / Math.log2(1.4), MODEL.primPurity[c]]] as const)
      if (amount) m = mul(d.map((x, i) => (i % 4 === 0 ? 1 : 0) + x * amount), m);
  });
  return new Float32Array([m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]);
}

export interface Geometry {
  /** the frame as it opens */
  w: number;
  h: number;
  turn: number;
  angle: number;
  crop: { l: number; t: number; r: number; b: number } | null;
}

/** Turned size of the frame. */
export const turnedSize = (g: Pick<Geometry, "w" | "h" | "turn">): [number, number] => (g.turn % 2 ? [g.h, g.w] : [g.w, g.h]);

/** How much the levelled picture grows so no empty corner shows (OmaRAW's ashift, cropmode 2). */
export function coverOf(angle: number, w: number, h: number): number {
  const t = (Math.abs(angle) * Math.PI) / 180;
  return Math.cos(t) + Math.max(w / h, h / w) * Math.sin(t);
}

/** Output size in base pixels and the map from output uv to base uv (column-major 3×3). */
export function frameMap(g: Geometry): { w: number; h: number; m: Float32Array } {
  const [W, H] = turnedSize(g);
  const c = g.crop ?? { l: 0, t: 0, r: 1, b: 1 };
  const s = coverOf(g.angle, W, H);
  const th = ((g.turn * 90 + g.angle) * Math.PI) / 180;
  const cos = Math.cos(th), sin = Math.sin(th);
  // output uv (u right, v down) → centred turned-box px
  const ax = (c.r - c.l) * W, bx = (c.l - 0.5) * W;
  const ay = (c.b - c.t) * H, by = (c.t - 0.5) * H;
  // undo the clockwise turn by th and the growth s: R(-th) = [cos sin; -sin cos], then /(w,h) + 0.5
  const m00 = (cos * ax) / s / g.w, m01 = (-sin * ax) / s / g.h;
  const m10 = (sin * ay) / s / g.w, m11 = (cos * ay) / s / g.h;
  const tx = (cos * bx + sin * by) / s / g.w + 0.5;
  const ty = (-sin * bx + cos * by) / s / g.h + 0.5;
  return { w: ax, h: ay, m: new Float32Array([m00, m01, 0, m10, m11, 0, tx, ty, 1]) };
}

export class Engine {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private tone: { p: WebGLProgram; u: Uniforms };
  private frame: { p: WebGLProgram; u: Uniforms };
  private base: WebGLTexture | null = null;
  private wide: WebGLTexture | null = null;
  private fine: WebGLTexture | null = null;
  private lut: WebGLTexture | null = null;
  private lutSize = 0;
  private curves: WebGLTexture;
  private dev: WebGLTexture | null = null;
  private devFb: WebGLFramebuffer | null = null;
  private small: WebGLTexture | null = null;
  private smallFb: WebGLFramebuffer | null = null;
  /** the glow of the lights: two small pictures the blur goes back and forth between */
  private halo: { t: WebGLTexture; fb: WebGLFramebuffer }[] = [];
  private hw = 0;
  private hh = 0;
  private pick: { p: WebGLProgram; u: Uniforms };
  private blur: { p: WebGLProgram; u: Uniforms };
  private bw = 0;
  private bh = 0;
  private start: Base | null = null;
  private lastTone = "";
  /** the light of the haze in this frame and how much of it there is */
  private air: { light: [number, number, number]; level: number } = { light: [1, 1, 1], level: 0.1 };
  /** calibration only: change the OmaRAW values before drawing */
  tweak: ((v: Values) => Values) | null = null;

  constructor(canvas: HTMLCanvasElement = document.createElement("canvas")) {
    this.canvas = canvas;
    const gl = canvas.getContext("webgl2", { preserveDrawingBuffer: true, premultipliedAlpha: false, antialias: false });
    if (!gl) throw new Error("this browser has no WebGL2");
    this.gl = gl;
    this.tone = compile(gl, TONE_FS);
    this.frame = compile(gl, FRAME_FS);
    this.pick = compile(gl, HALO_FS);
    this.blur = compile(gl, BLUR_FS);
    this.curves = texture(gl, null, 1, 1, gl.NEAREST);
    const vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }

  /** The base copy of a frame and its start. */
  setBase(img: HTMLImageElement | ImageBitmap, start: Base): void {
    const gl = this.gl;
    for (const t of [this.base, this.wide, this.fine, this.dev]) if (t) gl.deleteTexture(t);
    if (this.devFb) gl.deleteFramebuffer(this.devFb);
    for (const h of this.halo) (gl.deleteTexture(h.t), gl.deleteFramebuffer(h.fb));
    this.halo = [];
    this.bw = img.width;
    this.bh = img.height;
    this.start = start;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    this.base = texture(gl, img);
    this.wide = texture(gl, blurred(img, this.bw, this.bh, 16, 3));
    this.fine = texture(gl, blurred(img, this.bw, this.bh, 4, 1.5));
    this.dev = texture(gl, null, this.bw, this.bh);
    this.devFb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.devFb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.dev, 0);
    this.air = ambient(img, start.contrast * MODEL.sigmoidPower);
    this.lastTone = "";
  }

  get ready(): boolean {
    return this.base !== null;
  }

  /** A film table: `size`³ cells laid out as `size` slices side by side. Null takes it away. */
  setLut(l: Lut | null): void {
    const gl = this.gl;
    if (this.lut) gl.deleteTexture(this.lut);
    this.lut = l ? texture(gl, l.image) : null;
    this.lutSize = l ? l.size : 0;
    this.lastTone = "";
  }

  private toneKey(e: Edit, amount: number): string {
    const { turn, angle, crop, vignette, grain, ...rest } = e;
    return JSON.stringify(rest) + amount + this.lutSize + (this.tweak ? Math.random() : "");
  }

  private drawHalo(v: Values, s: Base): void {
    const gl = this.gl;
    if (!this.halo.length) {
      const k = Math.min(1, 400 / Math.max(this.bw, this.bh));
      this.hw = Math.max(8, Math.round(this.bw * k));
      this.hh = Math.max(8, Math.round(this.bh * k));
      for (let i = 0; i < 2; i++) {
        const t = texture(gl, null, this.hw, this.hh), fb = gl.createFramebuffer()!;
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
        this.halo.push({ t, fb });
      }
    }
    gl.viewport(0, 0, this.hw, this.hh);
    gl.activeTexture(gl.TEXTURE0);
    const pass = (to: number, from: WebGLTexture) => (gl.bindFramebuffer(gl.FRAMEBUFFER, this.halo[to].fb), gl.bindTexture(gl.TEXTURE_2D, from), gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4));
    let { p, u } = this.pick;
    gl.useProgram(p);
    gl.uniform1i(u.base, 0);
    gl.uniform3fv(u.wb, wbGains(s.temp, v.temperature, s.tint, v.tint));
    gl.uniform2f(u.px, 1 / this.hw, 1 / this.hh);
    gl.uniform1f(u.ev, v.exposure * MODEL.exposure);
    gl.uniform1f(u.c0, s.contrast * MODEL.sigmoidPower);
    gl.uniform1f(u.grey, MODEL.grey);
    gl.uniform1f(u.haloFrom, MODEL.haloFrom);
    pass(0, this.base!);
    ({ p, u } = this.blur);
    gl.useProgram(p);
    gl.uniform1i(u.src, 0);
    gl.uniform1f(u.sigma, Math.max(0.5, (MODEL.haloSize * Math.max(this.hw, this.hh)) / 1000));
    gl.uniform2f(u.dir, 1, 0);
    pass(1, this.halo[0].t);
    gl.uniform2f(u.dir, 0, 1);
    pass(0, this.halo[1].t);
  }

  private drawTone(e: Edit, lutAmount: number): void {
    const key = this.toneKey(e, lutAmount);
    if (key === this.lastTone) return;
    this.lastTone = key;
    const gl = this.gl, { p, u } = this.tone, s = this.start!;
    const v = this.tweak ? this.tweak(toOmaraw(e, s)) : toOmaraw(e, s);
    if (v.halation > 0) this.drawHalo(v, s);
    gl.useProgram(p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.devFb);
    gl.viewport(0, 0, this.bw, this.bh);
    const bind = (unit: number, t: WebGLTexture | null, name: string) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.uniform1i(u[name], unit);
    };
    bind(0, this.base, "base");
    bind(1, this.wide, "wide");
    bind(2, this.fine, "fine");
    bind(3, this.lut ?? this.base, "lut");
    bind(5, v.halation > 0 ? this.halo[0].t : this.base, "halo");
    gl.uniform1f(u.haloAmount, (v.halation / 100) * MODEL.halo);
    gl.uniform3f(u.haloTint, ...(MODEL.haloTint as [number, number, number]));
    bind(4, this.curves, "curves");
    if (v.curve) {
      const px = new Float32Array(257 * 4), at = (c: number) => v.curve!.points[v.curve!.linked ? 0 : c];
      for (let i = 0; i <= 256; i++) for (let c = 0; c < 3; c++) px[i * 4 + c] = curveAt(at(c), i / 256);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 257, 1, 0, gl.RGBA, gl.FLOAT, px);
    }
    gl.uniform1i(u.curveOn, v.curve ? 1 : 0);
    gl.uniform1i(u.curveLinked, v.curve?.linked ? 1 : 0);
    gl.uniform1f(u.curveGamma, CURVE.gamma);
    gl.uniform1f(u.curveScale, CURVE.scale);
    gl.uniform1i(u.mixOn, v.mixer ? 1 : 0);
    if (v.mixer) {
      gl.uniform1fv(u.mixHue, v.mixer.hue);
      gl.uniform1fv(u.mixSat, v.mixer.sat);
      gl.uniform1fv(u.mixBright, v.mixer.bright);
      gl.uniform1f(u.mixOffset, MODEL.mixOffset);
      gl.uniform1f(u.mixWidth, MODEL.mixWidth);
      gl.uniform1f(u.mixHueK, MODEL.mixHue);
      gl.uniform1f(u.mixSatK, MODEL.mixSat);
      gl.uniform1f(u.mixBrightK, MODEL.mixBright);
      gl.uniform1f(u.mixDarkK, MODEL.mixDark);
    }
    gl.uniformMatrix3fv(u.prim, false, primariesMatrix(v.primaries));
    const st = v.shadowTint, lift = st > 0 ? MODEL.liftMagenta : MODEL.liftGreen;
    gl.uniform3f(u.lift, ...(lift.map((c) => c * Math.abs(st)) as [number, number, number]));
    gl.uniform3fv(u.wb, wbGains(s.temp, v.temperature, s.tint, v.tint));
    gl.uniform1f(u.ev, v.exposure * MODEL.exposure);
    gl.uniform1f(u.c0, s.contrast * MODEL.sigmoidPower);
    gl.uniform1f(u.c1, v.contrast * MODEL.sigmoidPower);
    gl.uniform1fv(u.zones, new Float32Array(v.zones));
    gl.uniform1f(u.zoneOffset, MODEL.zoneOffset);
    gl.uniform1f(u.clarity, v.clarity * MODEL.clarity);
    gl.uniform1f(u.detail, (v.texture / 100) * MODEL.texture);
    gl.uniform1f(u.dehaze, v.dehaze * MODEL.dehaze);
    gl.uniform3f(u.air, ...this.air.light);
    gl.uniform1f(u.hazeMin, Math.min(1, Math.max(1 / 1024, Math.pow(this.air.level * MODEL.hazeLevel, 1.125 * 0.2))));
    gl.uniform1f(u.chroma, (v.chroma - s.chroma) * MODEL.chroma);
    gl.uniform1f(u.chromaBase, s.chroma);
    gl.uniform1f(u.vibrance0, s.vibrance);
    gl.uniform1f(u.vibrance1, s.vibrance + (v.vibrance - s.vibrance) * MODEL.vibrance);
    gl.uniform1f(u.saturation, v.saturation < 0 ? v.saturation : v.saturation * MODEL.saturation);
    gl.uniform1f(u.satDark, MODEL.satDark);
    gl.uniform1f(u.lutSize, this.lutSize);
    gl.uniform1f(u.lutAmount, this.lut ? lutAmount / 100 : 0);
    gl.uniform1f(u.grey, MODEL.grey);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private drawFrame(e: Edit, w: number, h: number, g: Geometry): void {
    const gl = this.gl, { p, u } = this.frame;
    const map = frameMap(g);
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.dev);
    gl.uniform1i(u.dev, 0);
    gl.uniformMatrix3fv(u.map, false, map.m);
    gl.uniform2f(u.outSize, w, h);
    gl.uniform1f(u.vignette, (e.vignette / 100) * MODEL.vignette);
    gl.uniform1f(u.vigStart, MODEL.vigStart);
    gl.uniform1f(u.grain, (e.grain / 100) * MODEL.grain);
    gl.uniform1f(u.grainSize, Math.max(1, (w / 1600) * MODEL.grainSize));
    gl.viewport(0, 0, w, h);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** Size of the output in base pixels for an edit (with its geometry). */
  outputSize(e: Edit): { w: number; h: number } {
    const m = frameMap({ w: this.bw, h: this.bh, turn: e.turn, angle: e.angle, crop: e.crop });
    return { w: m.w, h: m.h };
  }

  /**
   * Draw the frame with an edit into the canvas, `edge` px on its long side at most.
   * `geometry: false` leaves the turn, horizon and crop out (the crop tool shows the whole picture).
   */
  render(e: Edit, opts: { edge: number; lutAmount?: number; geometry?: boolean }): { w: number; h: number } {
    if (!this.base || !this.start) return { w: 0, h: 0 };
    const g: Geometry = opts.geometry === false ? { w: this.bw, h: this.bh, turn: 0, angle: 0, crop: null } : { w: this.bw, h: this.bh, turn: e.turn, angle: e.angle, crop: e.crop };
    this.drawTone(e, opts.lutAmount ?? e.look?.amount ?? 100);
    const map = frameMap(g);
    const k = Math.min(1, opts.edge / Math.max(map.w, map.h));
    const w = Math.max(1, Math.round(map.w * k)), h = Math.max(1, Math.round(map.h * k));
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null);
    this.drawFrame(e, w, h, g);
    return { w, h };
  }

  /** Histogram of what render() drew, from a copy at most 256 px on its long side. */
  histogram(e: Edit): Histogram {
    const gl = this.gl;
    const g: Geometry = { w: this.bw, h: this.bh, turn: e.turn, angle: e.angle, crop: e.crop };
    const map = frameMap(g);
    const k = 256 / Math.max(map.w, map.h);
    const w = Math.max(1, Math.round(map.w * k)), h = Math.max(1, Math.round(map.h * k));
    if (!this.small) {
      this.small = texture(gl, null, 256, 256, gl.NEAREST);
      this.smallFb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.smallFb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.small, 0);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.smallFb);
    this.drawFrame({ ...e, grain: 0 }, w, h, g);
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const r = new Uint32Array(256), gg = new Uint32Array(256), b = new Uint32Array(256);
    let lo = 0, hi = 0;
    for (let i = 0; i < px.length; i += 4) {
      r[px[i]]++;
      gg[px[i + 1]]++;
      b[px[i + 2]]++;
      if (px[i] === 0 || px[i + 1] === 0 || px[i + 2] === 0) lo++;
      if (px[i] === 255 || px[i + 1] === 255 || px[i + 2] === 255) hi++;
    }
    const n = w * h;
    return { r, g: gg, b, lo: lo / n, hi: hi / n };
  }

  destroy(): void {
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
