// Calibration of the preview against OmaRAW (dev only, `pnpm site:dev`, then /calib.html):
// the page develops a base render with an edit and compares it with OmaRAW's render of
// the same edit. window.calib.run(id, start, cases) returns the error of each case.
import { CURVE, NO_EDIT, toOmaraw, type Base, type Edit, type Values } from "../../src/site/edit";
import { Engine } from "./lib/gl/engine";
import { MODEL } from "./lib/gl/model";
import { loadLut } from "./lib/looks";

const load = (src: string) =>
  new Promise<HTMLImageElement>((ok, bad) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = bad;
    i.src = src;
  });

function pixels(src: CanvasImageSource, w: number, h: number): Uint8ClampedArray {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const x = c.getContext("2d", { willReadFrequently: true })!;
  x.drawImage(src, 0, 0, w, h);
  return x.getImageData(0, 0, w, h).data;
}

interface Case {
  name: string;
  edit?: Partial<Edit>;
  values?: Partial<Values>;
}

const engine = new Engine();
const bases = new Map<string, HTMLImageElement>();

async function run(id: number, start: Base, cases: Case[]) {
  if (!bases.has(String(id))) bases.set(String(id), await load(`/calib/${id}-base.jpg`));
  const base = bases.get(String(id))!;
  engine.setBase(base, start);
  const out: Record<string, { mae: number; d: number[]; bands: number[] }> = {};
  for (const c of cases) {
    const target = await load(`/calib/${id}-${c.name}.jpg`);
    engine.tweak = c.values ? (v) => ({ ...v, ...c.values }) : null;
    const r = engine.render({ ...NO_EDIT, ...(c.edit ?? {}) } as Edit, { edge: Math.max(base.width, base.height) });
    const a = pixels(engine.canvas, r.w, r.h), b = pixels(target, r.w, r.h);
    let mae = 0;
    const d = [0, 0, 0], bands = [0, 0, 0, 0, 0], bn = [0, 0, 0, 0, 0];
    for (let i = 0; i < a.length; i += 4) {
      for (let k = 0; k < 3; k++) {
        mae += Math.abs(a[i + k] - b[i + k]);
        d[k] += a[i + k] - b[i + k];
      }
      const lt = (b[i] * 0.2126 + b[i + 1] * 0.7152 + b[i + 2] * 0.0722) / 256;
      const band = Math.min(4, Math.floor(lt * 5));
      bands[band] += (a[i] * 0.2126 + a[i + 1] * 0.7152 + a[i + 2] * 0.0722) / 256 - lt;
      bn[band]++;
    }
    const n = a.length / 4;
    out[c.name] = { mae: +(mae / n / 3).toFixed(2), d: d.map((x) => +(x / n).toFixed(1)), bands: bands.map((x, i) => (bn[i] ? +((x / bn[i]) * 255).toFixed(1) : 0)) };
  }
  engine.tweak = null;
  return out;
}

(window as any).calib = { run, MODEL };
document.getElementById("out")!.textContent = "ready";

// The cases of each control, as rendered by ~/.cache/zerno/calib/gen.py, and a grid search.
const ZN = ["noise", "ultra_deep_blacks", "deep_blacks", "blacks", "shadows", "midtones", "highlights", "whites", "speculars"];
const CATS: Record<string, (s: Base) => Case[]> = {
  exp: () => [{ name: "exp-1", edit: { exposure: -1 } }, { name: "exp1", edit: { exposure: 1 } }],
  con: () => [-100, -50, 50, 100].map((v) => ({ name: `con${v}`, edit: { contrast: v } })),
  temp: (s) => [0.85, 1.2, 1.45].map((f) => ({ name: `temp${f}`, edit: { temp: Math.round(s.temp * f) - s.temp } })),
  tint: () => [-60, -30, 30, 60].map((t) => ({ name: `tint${t}`, edit: { tint: t } })),
  sat: () => [-100, -50, 50, 100].map((v) => ({ name: `sat${v}`, edit: { saturation: v } })),
  vib: () => [-100, -50, 50, 100].map((v) => ({ name: `vib${v}`, edit: { vibrance: v } })),
  tz: () => ["speculars", "whites", "highlights", "midtones", "shadows", "blacks", "deep_blacks"].flatMap((z) => [-1, 1].map((g) => ({ name: `tz-${z}${g}`, values: { zones: ZN.map((n) => (n === z ? g : 0)) } }))),
  cla: () => [-100, -50, 50, 100].map((v) => ({ name: `cla${v}`, edit: { clarity: v } })),
  tex: () => [-100, -50, 50, 100].map((v) => ({ name: `tex${v}`, edit: { texture: v } })),
  dhz: () => [-100, -50, 50, 100].map((v) => ({ name: `dhz${v}`, edit: { dehaze: v } })),
  vig: () => [-100, -50, 50, 100].map((v) => ({ name: `vig${v}`, edit: { vignette: v } })),
};
const STARTS: Record<number, Base> = {
  3849: { temp: 2618, tint: -30, contrast: 1.213, chroma: 0.075, vibrance: -0.5 },
  3700: { temp: 2441, tint: 41.338, contrast: 0.9192, chroma: 0, vibrance: -0.5 },
  3760: { temp: 2298, tint: -30, contrast: 0.9192, chroma: 0, vibrance: -0.5 },
};
async function score(c: string, noop = false): Promise<number> {
  let t = 0, n = 0;
  for (const [id, s] of Object.entries(STARTS)) {
    const r = await run(Number(id), s, CATS[c](s).map((x) => (noop ? { name: x.name } : x)));
    for (const k in r) (t += r[k].mae), n++;
  }
  return +(t / n).toFixed(2);
}
async function fit(c: string, key: keyof typeof MODEL, vals: number[]) {
  const res: [number, number][] = [];
  for (const v of vals) {
    (MODEL as any)[key] = v;
    res.push([v, await score(c)]);
  }
  res.sort((a, b) => a[1] - b[1]);
  (MODEL as any)[key] = res[0][0];
  return res;
}
async function report() {
  const out: Record<string, [number, number]> = {};
  for (const c of Object.keys(CATS)) out[c] = [await score(c, true), await score(c)];
  return out;
}
Object.assign((window as any).calib, { score, fit, report, CATS, STARTS, compare });

// The photographer's own edits against OmaRAW's renders of them (/calib/jobs.json, written by
// site/scripts/calib-edits.ts): the mean error over all of them, at `edge` px, and a search of
// the model's constants one at a time against it.
interface Job { id: number; start: Base; edit: Edit }
const imgs = new Map<string, HTMLImageElement>();
const img = async (src: string) => (imgs.has(src) ? imgs.get(src)! : (imgs.set(src, await load(src)), imgs.get(src)!));
let jobsCache: Job[] | null = null;
async function jobs(): Promise<Job[]> {
  jobsCache ??= await (await fetch(`/calib/jobs.json?${Date.now()}`)).json();
  return jobsCache!;
}
const targets = new Map<string, Uint8ClampedArray>();
async function edits(edge = 400): Promise<{ mean: number; each: Record<number, number> }> {
  const each: Record<number, number> = {};
  let t = 0;
  for (const j of await jobs()) {
    const base = await img(`/calib/${j.id}-base.jpg`);
    engine.setBase(base, j.start);
    const key = j.edit.look && !j.edit.look.key.startsWith("preset:") ? j.edit.look.key : "";
    engine.setLut(key ? await loadLut(key) : null);
    const r = engine.render({ ...j.edit, grain: 0 }, { edge });
    const tk = `${j.id}:${r.w}x${r.h}`;
    if (!targets.has(tk)) targets.set(tk, pixels(await img(`/calib/${j.id}-omaraw.jpg`), r.w, r.h));
    const a = pixels(engine.canvas, r.w, r.h), b = targets.get(tk)!;
    let m = 0;
    for (let i = 0; i < a.length; i += 4) m += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
    each[j.id] = m / (a.length / 4) / 3;
    t += each[j.id];
  }
  return { mean: +(t / Object.keys(each).length).toFixed(3), each };
}
async function fitEdits(plan: Record<string, number[]>, passes = 2) {
  const log: string[] = [];
  let best = (await edits()).mean;
  log.push(`start ${best}`);
  for (let p = 0; p < passes; p++)
    for (const [key, mults] of Object.entries(plan)) {
      const was = (MODEL as any)[key];
      let keep = was;
      for (const k of mults) {
        (MODEL as any)[key] = was * k;
        const s = (await edits()).mean;
        if (s < best - 0.005) (best = s), (keep = was * k);
      }
      (MODEL as any)[key] = keep;
      log.push(`${key} ${was} → ${+keep.toFixed(4)}: ${best}`);
    }
  return { best, model: { ...MODEL }, log };
}
Object.assign((window as any).calib, { edits, fitEdits });

// A saved edit of the site against OmaRAW's render of it: the page's preview over the base
// copy (/calib/<id>-base.jpg) next to the render (/calib/<id>-omaraw.jpg), geometry and film table included.
async function compare(id: number, start: Base, edit: Edit) {
  const base = await load(`/calib/${id}-base.jpg`);
  const target = await load(`/calib/${id}-omaraw.jpg`);
  engine.setBase(base, start);
  const key = edit.look && !edit.look.key.startsWith("preset:") ? edit.look.key : "";
  engine.setLut(key ? await loadLut(key) : null);
  const r = engine.render(edit, { edge: Math.max(target.width, target.height) });
  const a = pixels(engine.canvas, r.w, r.h), b = pixels(target, r.w, r.h);
  let mae = 0;
  const d = [0, 0, 0];
  for (let i = 0; i < a.length; i += 4)
    for (let k = 0; k < 3; k++) {
      mae += Math.abs(a[i + k] - b[i + k]);
      d[k] += a[i + k] - b[i + k];
    }
  const n = a.length / 4;
  return {
    mae: +(mae / n / 3).toFixed(2),
    d: d.map((x) => +(x / n).toFixed(1)),
    size: [r.w, r.h, target.width, target.height],
    previewed: !!key || !edit.look,
    png: engine.canvas.toDataURL("image/jpeg", 0.9),
  };
}

// Whole edits rendered through the agent's own plan() (/calib/xjobs.json, x<id>-<name>.jpg,
// x<id>-base.jpg): the error of doing nothing and of the preview, and how far each band of
// the base's brightness moved in OmaRAW and here.
async function cases(only = "", curve?: { gamma: number; scale: number }) {
  const list: (Job & { name: string })[] = await (await fetch(`/calib/xjobs.json?${Date.now()}`)).json();
  const out: Record<string, unknown> = {};
  const was = { ...CURVE };
  for (const j of list.filter((x) => x.name.includes(only))) {
    const base = await img(`/calib/x${j.id}-base.jpg`), target = await img(`/calib/x${j.id}-${j.name}.jpg`);
    const w = 400, h = Math.round((400 * base.height) / base.width);
    engine.setBase(base, j.start);
    engine.setLut(null);
    // the points as they were rendered, the scale under test
    const points = toOmaraw(j.edit, j.start).curve;
    engine.tweak = (v) => ({ ...v, curve: points });
    if (curve) Object.assign(CURVE, curve);
    engine.render(j.edit, { edge: 400 });
    Object.assign(CURVE, was);
    engine.tweak = null;
    const a = pixels(engine.canvas, w, h), b = pixels(target, w, h), o = pixels(base, w, h);
    let noop = 0, mae = 0;
    const om = [0, 0, 0, 0, 0], pr = [0, 0, 0, 0, 0], n = [0, 0, 0, 0, 0];
    for (let i = 0; i < a.length; i += 4) {
      const y = (p: Uint8ClampedArray) => p[i] * 0.2126 + p[i + 1] * 0.7152 + p[i + 2] * 0.0722;
      const band = [40, 80, 130, 190, 256].findIndex((t) => y(o) < t);
      n[band]++;
      om[band] += y(b) - y(o);
      pr[band] += y(a) - y(o);
      for (let k = 0; k < 3; k++) (noop += Math.abs(o[i + k] - b[i + k])), (mae += Math.abs(a[i + k] - b[i + k]));
    }
    const px = (a.length / 4) * 3, r = (x: number[]) => x.map((v, i) => (n[i] ? Math.round(v / n[i]) : 0)).join(" ");
    out[`${j.id} ${j.name}`] = `${(noop / px).toFixed(1)} → ${(mae / px).toFixed(1)} | omaraw ${r(om)} | preview ${r(pr)}`;
  }
  return out;
}
Object.assign((window as any).calib, { cases });
