// Calibration of the preview against OmaRAW (dev only, `pnpm site:dev`, then /calib.html):
// the page develops a base render with an edit and compares it with OmaRAW's render of
// the same edit. window.calib.run(id, start, cases) returns the error of each case.
import { NO_EDIT, type Base, type Edit, type Values } from "../../src/site/edit";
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
