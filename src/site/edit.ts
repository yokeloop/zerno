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
  /** "fuji:<name>" a table of the camera's films, "film:<name>" one of site/films.json, "builtin:<n>" an OmaRAW look, "preset:<name>" an OmaRAW preset */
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
  /**
   * The fields below are left out while they change nothing, so an edit saved before
   * they existed is still the same text (a version is found by it).
   * `scale` 2: Highlights, Shadows, Whites and Blacks in the wide weights; without it the
   * first, weaker ones, so an old edit keeps its look. 3 (2026-12-22): stronger again, and
   * Saturation is OmaRAW's own Saturation instead of half its Chroma.
   */
  scale?: 2 | 3;
  /** Color Mixer: hue, saturation, luminance of a colour, each -100..100 */
  mixer?: Mixer;
  /** tone curves, points 0..1 in both directions: `m` for all, then red, green and blue */
  curve?: Curves;
  /** Calibration: hue and saturation of the three primaries, tint of the shadows, -100..100 */
  calib?: Calib;
  /** the red glow film without its backing throws around lights (CineStill), 0..100; left out at zero */
  halation?: number;
}

export const COLORS = ["red", "orange", "yellow", "green", "cyan", "blue", "lavender", "magenta"] as const;
export type Color = (typeof COLORS)[number];
/** Lightroom's names and the swatches of the mixer */
export const COLOR_NAMES: Record<Color, [string, string]> = {
  red: ["Red", "#e0483e"], orange: ["Orange", "#e8893a"], yellow: ["Yellow", "#e3c93b"], green: ["Green", "#55b356"],
  cyan: ["Aqua", "#45bcc0"], blue: ["Blue", "#4a78e0"], lavender: ["Purple", "#8d5fd8"], magenta: ["Magenta", "#d457b4"],
};
export type Mixer = Partial<Record<Color, [number, number, number]>>;
export type Point = [number, number];
export const CHANNELS = ["m", "r", "g", "b"] as const;
export type Channel = (typeof CHANNELS)[number];
export type Curves = Partial<Record<Channel, Point[]>>;
export const CALIB = ["st", "rh", "rs", "gh", "gs", "bh", "bs"] as const;
export type CalibKey = (typeof CALIB)[number];
export type Calib = Partial<Record<CalibKey, number>>;
export const CALIB_NAMES: Record<CalibKey, [string, string, string]> = {
  st: ["Shadows", "Tint", "linear-gradient(90deg,#3fae4f,#8a8a8a,#c64fc2)"],
  rh: ["Red Primary", "Hue", "linear-gradient(90deg,#d8408c,#d8463a,#e08a34)"], rs: ["Red Primary", "Saturation", "linear-gradient(90deg,#8a8a8a,#d8463a)"],
  gh: ["Green Primary", "Hue", "linear-gradient(90deg,#c9c13a,#4fae4f,#3cb89a)"], gs: ["Green Primary", "Saturation", "linear-gradient(90deg,#8a8a8a,#4fae4f)"],
  bh: ["Blue Primary", "Hue", "linear-gradient(90deg,#38aeb8,#4468d8,#8a50d0)"], bs: ["Blue Primary", "Saturation", "linear-gradient(90deg,#8a8a8a,#4468d8)"],
};

export type Tone = Exclude<keyof Edit, "turn" | "angle" | "crop" | "look" | "scale" | "mixer" | "curve" | "calib">;
export const ZONE_KEYS = ["whites", "highlights", "shadows", "blacks"] as const;
/** the controls whose meaning `scale` names */
export const SCALED = [...ZONE_KEYS, "saturation"] as const;
export const isScaled = (k: Tone): boolean => (SCALED as readonly string[]).includes(k);
/** The same edit on the newest scale, about as strong as it was: done at the first touch of one of its controls. */
export function rescale(e: Edit): Edit {
  if (e.scale === 3) return e;
  const k = e.scale === 2 ? 0.85 : 0.45;
  const out: Edit = { ...e, scale: 3 };
  for (const z of ZONE_KEYS) out[z] = Math.round(e[z] * k);
  return out;
}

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
  { key: "halation", label: "Halation", section: "effects", min: 0, max: 100, step: 1, track: "linear-gradient(90deg,#2a2a2a,#e0483e)" },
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
  const { scale, mixer, curve, calib, halation, ...rest } = (x ?? {}) as Partial<Edit>;
  const e = { ...NO_EDIT, ...rest } as Edit;
  // what changes nothing is left out, the rest always in one order: the same edit is the same text
  if (scale === 2 && ZONE_KEYS.some((k) => e[k] !== 0)) e.scale = 2;
  if (scale === 3 && SCALED.some((k) => e[k] !== 0)) e.scale = 3;
  const mix: Mixer = {};
  for (const c of COLORS) if (mixer?.[c]?.some((v) => v !== 0)) mix[c] = [...mixer[c]!];
  if (Object.keys(mix).length) e.mixer = mix;
  const cv: Curves = {};
  for (const c of CHANNELS) if (curve?.[c] && !isStraight(curve[c]!)) cv[c] = curve[c]!.map((p) => [p[0], p[1]]);
  if (Object.keys(cv).length) e.curve = cv;
  const cal: Calib = {};
  for (const k of CALIB) if (calib?.[k]) cal[k] = calib[k];
  if (Object.keys(cal).length) e.calib = cal;
  if (halation) e.halation = halation;
  return e;
}

export const STRAIGHT: Point[] = [[0, 0], [1, 1]];
const isStraight = (p: Point[]): boolean => p.every(([x, y]) => Math.abs(x - y) < 1e-6) && p[0][0] === 0 && p[p.length - 1][0] === 1;

/**
 * The curve through the points at `x`: monotone cubic Hermite, what OmaRAW draws for
 * curve type 2. Flat before the first point and after the last.
 */
export function curveAt(p: Point[], x: number): number {
  const n = p.length;
  if (x <= p[0][0]) return p[0][1];
  if (x >= p[n - 1][0]) return p[n - 1][1];
  const d: number[] = [], m: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0]));
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], q = a * a + b * b;
    if (q > 9) { const t = 3 / Math.sqrt(q); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  let i = 0;
  while (x > p[i + 1][0]) i++;
  const h = p[i + 1][0] - p[i][0], t = (x - p[i][0]) / h, t2 = t * t, t3 = t2 * t;
  const y = (2 * t3 - 3 * t2 + 1) * p[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * p[i + 1][1] + (t3 - t2) * h * m[i + 1];
  return Math.min(1, Math.max(0, y));
}

/** What a channel's curve does after the common one. */
export const channelAt = (c: Curves, ch: "r" | "g" | "b", x: number): number => {
  const y = c.m ? curveAt(c.m, x) : x;
  return c[ch] ? curveAt(c[ch]!, y) : y;
};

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
    if (typeof x.look.key !== "string" || !/^(fuji|film|builtin|preset):.{1,80}$/.test(x.look.key)) throw new Error("edit: look.key is fuji:, film:, builtin: or preset:");
    look = { key: x.look.key, amount: num(x.look.amount, 0, 200, "look.amount") };
  }
  const e = { turn: x.turn, angle: num(x.angle, -45, 45, "angle"), crop, look } as Edit;
  for (const c of CONTROLS) e[c.key] = num(x[c.key], c.min, c.max, c.key);
  if (x.scale !== undefined && x.scale !== 2 && x.scale !== 3) throw new Error("edit: scale is 2, 3 or left out");
  if (x.scale) e.scale = x.scale;
  if (x.mixer) {
    e.mixer = {};
    for (const [k, v] of Object.entries(x.mixer)) {
      if (!(COLORS as readonly string[]).includes(k) || !Array.isArray(v) || v.length !== 3) throw new Error("edit: mixer is {colour: [hue, saturation, luminance]}");
      e.mixer[k as Color] = v.map((n) => num(n ?? NaN, -100, 100, `mixer.${k}`)) as [number, number, number];
    }
  }
  if (x.curve) {
    e.curve = {};
    for (const [k, v] of Object.entries(x.curve)) {
      if (!(CHANNELS as readonly string[]).includes(k) || !Array.isArray(v) || v.length < 2 || v.length > 12) throw new Error("edit: curve is {m, r, g, b: 2 to 12 points}");
      const p = v.map((q: any) => [num(q?.[0] ?? NaN, 0, 1, "curve x"), num(q?.[1] ?? NaN, 0, 1, "curve y")] as Point);
      if (p.some((q, i) => i > 0 && q[0] - p[i - 1][0] < 0.005)) throw new Error("edit: curve points go from left to right");
      e.curve[k as Channel] = p;
    }
  }
  if (x.calib) {
    e.calib = {};
    for (const [k, v] of Object.entries(x.calib)) {
      if (!(CALIB as readonly string[]).includes(k)) throw new Error("edit: unknown calib field");
      e.calib[k as CalibKey] = num(v ?? NaN, -100, 100, `calib.${k}`);
    }
  }
  // one order of the fields, so the same edit is the same text
  return normalize(e);
}

export const isPlain = (e: Edit | null): boolean =>
  !e || (e.turn === 0 && e.angle === 0 && e.crop === null && e.look === null && !e.mixer && !e.curve && !e.calib && CONTROLS.every((c) => !e[c.key]));

/** Only the geometry of an edit: what the camera copy shows in the comparison. */
export const geometryOf = (e: Edit): Edit => ({ ...NO_EDIT, turn: e.turn, angle: e.angle, crop: e.crop });

/** An edit without its geometry: what one frame can hand to another. */
export const settingsOf = (e: Edit): Edit => normalize({ ...e, turn: 0, angle: 0, crop: null });

/** Settings laid over another frame: its geometry stays. */
export const withSettings = (e: Edit, settings: Edit): Edit => normalize({ ...settings, turn: e.turn, angle: e.angle, crop: e.crop });

export interface Style {
  /** the settings as text: the same settings are the same style */
  key: string;
  edit: Edit;
  /** the frames that wear it */
  ids: number[];
  /** when a frame of the selection first wore it */
  since: string;
}

/** The settings of an edit as text; null when there is nothing to hand on. */
export function styleKey(e: Edit | null): string | null {
  if (!e) return null;
  const s = settingsOf(e);
  return isPlain(s) ? null : JSON.stringify(s);
}

/**
 * The styles of a selection: every different set of settings its frames wear now, in the
 * order they were made, the first on top, so none of them jumps when it is used again
 * (photographer, 2026-12-23). Nothing is saved for it: a style is there while a frame wears
 * it. A rejected frame and one with nothing but a crop give none.
 */
export function styles(frames: { id: number; flag: number; edit: Edit | null; since?: string | null }[]): Style[] {
  const out = new Map<string, Style>();
  for (const f of frames) {
    const key = f.flag === -1 ? null : styleKey(f.edit);
    if (!key) continue;
    const s = out.get(key), since = f.since ?? "9999";
    if (!s) out.set(key, { key, edit: settingsOf(f.edit!), ids: [f.id], since });
    else {
      s.ids.push(f.id);
      if (since < s.since) s.since = since;
    }
  }
  return [...out.values()].sort((a, b) => (a.since < b.since ? -1 : a.since > b.since ? 1 : a.ids[0] - b.ids[0]));
}

const LIGHT = ["exposure", "contrast", "highlights", "shadows", "whites", "blacks"] as const;
/** Variants of one style, the darkest first. */
export interface Family {
  /** the key of the style it began with */
  key: string;
  variants: Style[];
}

/**
 * Styles that differ from an earlier one in one or two controls of Light and in nothing else
 * are that style made darker or lighter, not styles of their own (photographer, 2026-12-23).
 * `tried` are settings worn a moment ago and by no frame now: they stay as variants of a
 * style that is there, so one can go back and forth between them.
 */
export function families(list: Style[], tried: Edit[] = []): Family[] {
  const bare = (e: Edit) => JSON.stringify(normalize({ ...e, ...Object.fromEntries(LIGHT.map((k) => [k, 0])) }));
  const out: { first: Style; bare: string; variants: Style[] }[] = [];
  const homeOf = (e: Edit, b = bare(e)) => out.find((f) => f.bare === b && LIGHT.filter((k) => f.first.edit[k] !== e[k]).length <= 2);
  for (const s of list) {
    const b = bare(s.edit), home = homeOf(s.edit, b);
    if (home) home.variants.push(s);
    else out.push({ first: s, bare: b, variants: [s] });
  }
  for (const edit of tried) {
    const key = JSON.stringify(edit), home = homeOf(edit);
    if (home && !home.variants.some((s) => s.key === key)) home.variants.push({ key, edit, ids: [], since: "" });
  }
  const light = (e: Edit) => e.exposure * 100 + (e.shadows + e.highlights + e.whites + e.blacks) / 4;
  return out.map((f) => ({ key: f.first.key, variants: f.variants.sort((a, b) => light(a.edit) - light(b.edit) || a.edit.contrast - b.edit.contrast) }));
}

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
  for (const c of CONTROLS) if ((a[c.key] ?? 0) !== (b[c.key] ?? 0)) parts.push(`${c.label} ${show(c.key, b[c.key] ?? 0)}`);
  const sg = (v: number) => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(Math.round(v));
  for (const c of COLORS)
    ["Hue", "Saturation", "Luminance"].forEach((w, i) => {
      const y = b.mixer?.[c]?.[i] ?? 0;
      if ((a.mixer?.[c]?.[i] ?? 0) !== y) parts.push(`${COLOR_NAMES[c][0]} ${w} ${sg(y)}`);
    });
  for (const [c, w] of [["m", "Curve"], ["r", "Red curve"], ["g", "Green curve"], ["b", "Blue curve"]] as const)
    if (JSON.stringify(a.curve?.[c]) !== JSON.stringify(b.curve?.[c])) parts.push(b.curve?.[c] ? w : `${w} reset`);
  for (const k of CALIB) if ((a.calib?.[k] ?? 0) !== (b.calib?.[k] ?? 0)) parts.push(`${CALIB_NAMES[k][0]} ${CALIB_NAMES[k][1]} ${sg(b.calib?.[k] ?? 0)}`);
  return parts.join(", ") || "No change";
}

export const lookName = (key: string): string => key.replace(/^(fuji|film|builtin|preset):/, "");
/** The key of a film table by its name in OmaRAW: the films of site/films.json are called "film <name>" there. */
export const lookKey = (name: string): string => (name.startsWith("film ") ? `film:${name.slice(5)}` : `fuji:${name}`);

/** The frame's start in OmaRAW's units: what the base copy on the site was rendered with. */
export interface Base {
  temp: number;
  tint: number;
  contrast: number;
  chroma: number;
  vibrance: number;
}

export const NEUTRAL_BASE: Base = { temp: 5000, tint: 0, contrast: 1.5, chroma: 0, vibrance: 0 };

/** How the glow of `halation` looks in OmaRAW's module: reach, red to orange, colour, from what light on. */
export const HALATION = { scatter: 30, dye: 35, boost: 75, threshold: 20 } as const;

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

/**
 * The wide weights (2026-12-22): up to about 1.7 EV at ±100, the shadows down to where a
 * night frame lives. No zone moves more than 0.8 EV against its neighbour, so a full
 * slider flattens the tones and never turns them over.
 */
const WIDE_WEIGHTS: typeof ZONE_WEIGHTS = {
  whites:     [0,   0,   0,   0,   0,    0,   0.2, 0.8, 1.5],
  highlights: [0,   0,   0,   0,   0.15, 0.6, 1.2, 1.6, 1.4],
  shadows:    [0.3, 0.9, 1.5, 1.7, 1.4,  0.8, 0.2, 0,   0],
  blacks:     [1.8, 1.8, 1.5, 0.9, 0.3,  0,   0,   0,   0],
};

/**
 * The weights of scale 3 (2026-12-22): up to OmaRAW's own limit of 2 EV a zone, each slider on
 * the tones it names. The shadows and the blacks reach the tones a dark street really has.
 */
const FULL_WEIGHTS: typeof ZONE_WEIGHTS = {
  whites:     [0,   0,   0,   0,   0,   0.1, 0.5, 1.2, 2.0],
  highlights: [0,   0,   0,   0,   0,   0.3, 1.2, 1.9, 1.9],
  shadows:    [0.6, 1.4, 2.0, 2.0, 1.9, 1.2, 0.4, 0,   0],
  blacks:     [2.0, 2.0, 2.0, 1.6, 0.8, 0.2, 0,   0,   0],
};

/**
 * OmaRAW's RGB curve works in scene light on a scale of its own, t = (x · scale)^(1/gamma);
 * fitted on 2026-12-22 to renders of #1984 and #3849. The photographer draws over the display's tones
 * (the histogram), so the points are carried over: a tone of the display is the scene light
 * the tone mapper shows as it, at the frame's contrast.
 */
export const CURVE = { gamma: 3.337, scale: 0.373, grey: 0.1845, power: 1.17 };
const kOf = (p: number) => CURVE.grey * Math.pow((1 - CURVE.grey) / CURVE.grey, 1 / p);
export function curveScale(d: number, contrast: number): number {
  const p = contrast * CURVE.power;
  const lin = d <= 0.04045 ? d / 12.92 : Math.pow((d + 0.055) / 1.055, 2.4);
  const y = Math.min(0.996, Math.max(1e-5, lin));
  return Math.min(1, Math.pow(kOf(p) * Math.pow(y / (1 - y), 1 / p) * CURVE.scale, 1 / CURVE.gamma));
}
const TONES = [0.03, 0.07, 0.13, 0.2, 0.28, 0.37, 0.47, 0.57, 0.67, 0.77, 0.86, 0.94];
/** OmaRAW's points of the curves: one for all channels together, or one each. */
export function omarawCurve(c: Curves, contrast: number): { linked: boolean; points: Point[][] } {
  const linked = !c.r && !c.g && !c.b;
  const T = (d: number) => curveScale(d, contrast);
  const of = (f: (x: number) => number): Point[] =>
    [[0, f(0) <= 0 ? 0 : T(f(0))] as Point, ...TONES.map((d): Point => [T(d), T(f(d))]), [1, f(1) >= 1 ? 1 : T(f(1))] as Point].map(([x, y]) => [r4(x), r4(y)]);
  return { linked, points: linked ? [of((x) => curveAt(c.m!, x))] : (["r", "g", "b"] as const).map((ch) => of((x) => channelAt(c, ch, x))) };
}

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
  /** colorbalancergb.saturation_global, -1 grey .. 1 */
  saturation: number;
  /** vignette.brightness -1..1 */
  vignette: number;
  /** grain.strength 0..100 */
  grain: number;
  /** omarawhalation.strength 0..100, its other values are HALATION */
  halation: number;
  /** colorequal, over the start's own: hue in degrees, factors of saturation and brightness, by COLORS */
  mixer: { hue: number[]; sat: number[]; bright: number[] } | null;
  curve: { linked: boolean; points: Point[][] } | null;
  /** primaries: hue in radians and purity of red, green, blue */
  primaries: [number, number][] | null;
  /** omarawgrade lift, -1 green .. 1 magenta */
  shadowTint: number;
}

const clampTo = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

export function toOmaraw(e: Edit, b: Base): Values {
  const zones = ZONES.map((_, i) =>
    r4(clampTo((["whites", "highlights", "shadows", "blacks"] as const).reduce((s, k) => s + ((e.scale === 3 ? FULL_WEIGHTS : e.scale === 2 ? WIDE_WEIGHTS : ZONE_WEIGHTS)[k][i] * e[k]) / 100, 0), -2, 2)),
  );
  const contrast = r4(clampTo(b.contrast * Math.pow(2, e.contrast / 100), 0.1, 10));
  const mix = (i: number, f: (v: number) => number) => COLORS.map((c) => r4(f(e.mixer?.[c]?.[i] ?? 0)));
  const cal = (k: CalibKey) => e.calib?.[k] ?? 0;
  return {
    temperature: Math.round(clampTo(b.temp + e.temp, 1667, 25000)),
    tint: r4(clampTo(b.tint + e.tint, -100, 100)),
    exposure: r4(e.exposure),
    contrast,
    zones,
    texture: r4(e.texture),
    clarity: r4(e.clarity / 100),
    dehaze: r4(e.dehaze / 100),
    vibrance: r4(clampTo(b.vibrance + e.vibrance / 100, -1, 1)),
    chroma: r4(clampTo(b.chroma + (e.scale === 3 ? 0 : e.saturation / 200), -1, 1)),
    saturation: e.scale === 3 ? r4(e.saturation / 100) : 0,
    vignette: r4(e.vignette / 100),
    grain: r4(e.grain),
    halation: r4(e.halation ?? 0),
    mixer: e.mixer ? { hue: mix(0, (v) => v * 0.3), sat: mix(1, (v) => 1 + v / 100), bright: mix(2, (v) => 1 + (v * 0.4) / 100) } : null,
    curve: e.curve ? omarawCurve(e.curve, contrast) : null,
    primaries: CALIB.some((k) => k !== "st" && cal(k)) ? ([["rh", "rs"], ["gh", "gs"], ["bh", "bs"]] as const).map(([h, s]): [number, number] => [r4((cal(h) / 100) * 0.34), r4(Math.pow(2, cal(s) / 100))]) : null,
    shadowTint: r4(cal("st") / 100),
  };
}
