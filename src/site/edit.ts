// The photographer's edit of one frame, shared by the server (src/site) and the page
// (site/): one list of controls, one check. The controls are Lightroom's basic panel
// with the same meaning; the agent carries them into the RAF through OmaRAW
// (src/site/apply.ts says which module each one moves).
//
// Geometry: `turn` quarter turns clockwise from the frame as it opens, `angle` degrees
// clockwise for the horizon (the empty corners are cut keeping the proportions), `crop`
// left, top, right, bottom in fractions of the turned and levelled picture.
// Everything else is laid over the frame's start (its edit before the site touched it):
// `temp` Kelvin and `tint` OmaRAW's tint units added to the start's white balance,
// `exposure` EV, the rest -100..100 (grain 0..100). `look` is a filter: a camera film
// table, an OmaRAW look or an OmaRAW preset, with its amount in percent.

export interface Crop {
  l: number;
  t: number;
  r: number;
  b: number;
}

export interface Look {
  /** "fuji:<name>" a film table, "builtin:<n>" an OmaRAW look, "preset:<name>" an OmaRAW preset */
  key: string;
  /** 0..200, 100 as made */
  amount: number;
}

export interface Edit {
  turn: number;
  angle: number;
  crop: Crop | null;
  temp: number;
  tint: number;
  exposure: number;
  contrast: number;
  highlights: number;
  shadows: number;
  whites: number;
  blacks: number;
  texture: number;
  clarity: number;
  dehaze: number;
  vibrance: number;
  saturation: number;
  vignette: number;
  grain: number;
  look: Look | null;
}

export type Tone = Exclude<keyof Edit, "turn" | "angle" | "crop" | "look">;

export interface Control {
  key: Tone;
  label: string;
  section: "light" | "color" | "effects";
  min: number;
  max: number;
  step: number;
  /** the gradient under the slider, as in Lightroom */
  track: string;
}

const TONE = "linear-gradient(90deg,#1a1a1a,#d9d9d9)";
const PLAIN = "linear-gradient(90deg,#3a3a3a,#3a3a3a)";

export const CONTROLS: Control[] = [
  { key: "temp", label: "Temp", section: "color", min: -4000, max: 4000, step: 50, track: "linear-gradient(90deg,#3b6fd8,#d9d9d9,#e2b23a)" },
  { key: "tint", label: "Tint", section: "color", min: -100, max: 100, step: 1, track: "linear-gradient(90deg,#3fae4f,#d9d9d9,#c64fc2)" },
  { key: "vibrance", label: "Vibrance", section: "color", min: -100, max: 100, step: 1, track: "linear-gradient(90deg,#8a8a8a,#c07a3a)" },
  { key: "saturation", label: "Saturation", section: "color", min: -100, max: 100, step: 1, track: "linear-gradient(90deg,#8a8a8a,#d8463a)" },
  { key: "exposure", label: "Exposure", section: "light", min: -5, max: 5, step: 0.05, track: TONE },
  { key: "contrast", label: "Contrast", section: "light", min: -100, max: 100, step: 1, track: TONE },
  { key: "highlights", label: "Highlights", section: "light", min: -100, max: 100, step: 1, track: TONE },
  { key: "shadows", label: "Shadows", section: "light", min: -100, max: 100, step: 1, track: TONE },
  { key: "whites", label: "Whites", section: "light", min: -100, max: 100, step: 1, track: TONE },
  { key: "blacks", label: "Blacks", section: "light", min: -100, max: 100, step: 1, track: TONE },
  { key: "texture", label: "Texture", section: "effects", min: -100, max: 100, step: 1, track: PLAIN },
  { key: "clarity", label: "Clarity", section: "effects", min: -100, max: 100, step: 1, track: PLAIN },
  { key: "dehaze", label: "Dehaze", section: "effects", min: -100, max: 100, step: 1, track: PLAIN },
  { key: "vignette", label: "Vignette", section: "effects", min: -100, max: 100, step: 1, track: "linear-gradient(90deg,#1a1a1a,#d9d9d9)" },
  { key: "grain", label: "Grain", section: "effects", min: 0, max: 100, step: 1, track: PLAIN },
];

export const SECTIONS: { key: Control["section"]; label: string }[] = [
  { key: "light", label: "Light" },
  { key: "color", label: "Color" },
  { key: "effects", label: "Effects" },
];

export const NO_EDIT: Edit = {
  turn: 0, angle: 0, crop: null,
  temp: 0, tint: 0, exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0,
  texture: 0, clarity: 0, dehaze: 0, vibrance: 0, saturation: 0, vignette: 0, grain: 0,
  look: null,
};

/** An edit saved by an older page (geometry, exposure, contrast, saturation) with the missing controls at zero. */
export function normalize(x: Partial<Edit> | null | undefined): Edit {
  return { ...NO_EDIT, ...(x ?? {}) } as Edit;
}

export function checkEdit(x: any): Edit {
  const num = (v: any, lo: number, hi: number, what: string) => {
    if (v === undefined) return 0;
    if (typeof v !== "number" || !Number.isFinite(v) || v < lo || v > hi) throw new Error(`edit: ${what} is ${lo} to ${hi}`);
    return v;
  };
  if (!x || typeof x !== "object") throw new Error("edit: not an object");
  if (!Number.isInteger(x.turn) || x.turn < 0 || x.turn > 3) throw new Error("edit: turn is 0 to 3");
  let crop: Crop | null = null;
  if (x.crop !== null && x.crop !== undefined) {
    const c = x.crop;
    const l = num(c.l, 0, 1, "crop.l"), t = num(c.t, 0, 1, "crop.t"), r = num(c.r, 0, 1, "crop.r"), b = num(c.b, 0, 1, "crop.b");
    if (r - l < 0.05 || b - t < 0.05) throw new Error("edit: the crop is too small");
    crop = l === 0 && t === 0 && r === 1 && b === 1 ? null : { l, t, r, b };
  }
  let look: Look | null = null;
  if (x.look !== null && x.look !== undefined) {
    if (typeof x.look.key !== "string" || !/^(fuji|builtin|preset):.{1,80}$/.test(x.look.key)) throw new Error("edit: look.key is fuji:, builtin: or preset:");
    look = { key: x.look.key, amount: num(x.look.amount, 0, 200, "look.amount") };
  }
  const e = { turn: x.turn, angle: num(x.angle, -45, 45, "angle"), crop, look } as Edit;
  for (const c of CONTROLS) e[c.key] = num(x[c.key], c.min, c.max, c.key);
  // one order of the fields, so the same edit is the same text
  return normalize(e);
}

export const isPlain = (e: Edit | null): boolean =>
  !e || (e.turn === 0 && e.angle === 0 && e.crop === null && e.look === null && CONTROLS.every((c) => e[c.key] === 0));

/** Only the geometry of an edit: what the camera copy shows in the comparison. */
export const geometryOf = (e: Edit): Edit => ({ ...NO_EDIT, turn: e.turn, angle: e.angle, crop: e.crop });

/** How a control's value reads: "+0.40" for exposure, "+12" for the rest, Kelvin over the start for temp. */
export function show(key: Tone, v: number, startTemp?: number): string {
  if (key === "temp" && startTemp) return String(Math.round((startTemp + v) / 50) * 50);
  if (key === "exposure") return (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(2);
  return (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(Math.round(v));
}

/** One line for the history: what changed from `a` to `b`. */
export function describe(a: Edit, b: Edit): string {
  const parts: string[] = [];
  if (a.turn !== b.turn) parts.push("Rotate");
  if (a.angle !== b.angle) parts.push(`Straighten ${b.angle > 0 ? "+" : ""}${b.angle.toFixed(1)}°`);
  if (JSON.stringify(a.crop) !== JSON.stringify(b.crop)) parts.push(b.crop ? "Crop" : "Crop reset");
  if (JSON.stringify(a.look) !== JSON.stringify(b.look)) parts.push(b.look ? `Filter ${lookName(b.look.key)} ${b.look.amount}` : "Filter off");
  for (const c of CONTROLS) if (a[c.key] !== b[c.key]) parts.push(`${c.label} ${show(c.key, b[c.key])}`);
  return parts.join(", ") || "No change";
}

export const lookName = (key: string): string => key.replace(/^(fuji|builtin|preset):/, "");

/** The frame's start in OmaRAW's units: what the base copy on the site was rendered with. */
export interface Base {
  temp: number;
  tint: number;
  contrast: number;
  chroma: number;
  vibrance: number;
}

export const NEUTRAL_BASE: Base = { temp: 5000, tint: 0, contrast: 1.5, chroma: 0, vibrance: 0 };

/** OmaRAW's tone equalizer zones, darkest first: -8 EV … 0 EV. */
export const ZONES = ["noise", "ultra_deep_blacks", "deep_blacks", "blacks", "shadows", "midtones", "highlights", "whites", "speculars"] as const;

/**
 * How much each tone slider at +100 moves each zone, in EV. Whites and Blacks reach the
 * ends, Highlights and Shadows the middle; neighbours overlap a little, as Lightroom's do.
 */
const ZONE_WEIGHTS: Record<"whites" | "highlights" | "shadows" | "blacks", number[]> = {
  //          -8   -7   -6   -5   -4   -3   -2   -1    0
  whites:     [0,   0,   0,   0,   0,   0,   0.1, 0.5, 1.0],
  highlights: [0,   0,   0,   0,   0,   0.3, 1.0, 0.6, 0.2],
  shadows:    [0,   0,   0,   0.4, 1.0, 0.4, 0,   0,   0],
  blacks:     [0.8, 1.0, 1.0, 0.5, 0.1, 0,   0,   0,   0],
};

/** The values OmaRAW gets for an edit over a frame's start; the page draws with the same numbers. */
export interface Values {
  temperature: number;
  tint: number;
  /** EV added to the start's exposure */
  exposure: number;
  contrast: number;
  /** tone equalizer, EV per zone */
  zones: number[];
  /** diffuse.texture -100..100 */
  texture: number;
  /** bilat.detail, local contrast: 0 is none */
  clarity: number;
  /** hazeremoval.strength -1..1 */
  dehaze: number;
  vibrance: number;
  chroma: number;
  /** vignette.brightness -1..1 */
  vignette: number;
  /** grain.strength 0..100 */
  grain: number;
}

const clampTo = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

export function toOmaraw(e: Edit, b: Base): Values {
  const zones = ZONES.map((_, i) =>
    r4(clampTo((["whites", "highlights", "shadows", "blacks"] as const).reduce((s, k) => s + (ZONE_WEIGHTS[k][i] * e[k]) / 100, 0), -2, 2)),
  );
  return {
    temperature: Math.round(clampTo(b.temp + e.temp, 1667, 25000)),
    tint: r4(clampTo(b.tint + e.tint, -100, 100)),
    exposure: r4(e.exposure),
    contrast: r4(clampTo(b.contrast * Math.pow(2, e.contrast / 100), 0.1, 10)),
    zones,
    texture: r4(e.texture),
    clarity: r4(e.clarity / 100),
    dehaze: r4(e.dehaze / 100),
    vibrance: r4(clampTo(b.vibrance + e.vibrance / 100, -1, 1)),
    chroma: r4(clampTo(b.chroma + e.saturation / 200, -1, 1)),
    vignette: r4(e.vignette / 100),
    grain: r4(e.grain),
  };
}
