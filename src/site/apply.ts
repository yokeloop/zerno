// zerno site apply: the photographer's edits from the site carried into the RAF.
// For each edit that waits: the frame's start (its edit as it was before the site
// first touched it) is read once and kept; the edit is laid over that start, so
// saving the same frame again on the site replaces the last edit instead of piling
// up. Then OmaRAW renders the frame, the render goes to the site as <id>-r.jpg and
// <id>-rs.jpg, and the edit is marked applied. Measured in docs/omaraw-calls.md,
// section 13: flip turns first, ashift levels and cuts the empty corners keeping the
// proportions (a positive OmaRAW angle turns the picture counterclockwise), and
// setCrop takes fractions of the turned and levelled picture.

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Op } from "../omaraw.ts";
import { param } from "../series/edit.ts";
import { COLORS, describe, HALATION, lookKey, NO_EDIT, toOmaraw, ZONES, type Base, type Edit } from "./edit.ts";
import type { EditRow } from "./store.ts";

export interface Start {
  exposure: number;
  contrast: number;
  chroma: number;
  /** white balance and vibrance of the start; missing in starts kept before 2026-12-22 */
  temp?: number;
  tint?: number;
  vibrance?: number;
  /** the start's own colour equalizer, hue, sat and bright of every colour: the mixer is laid over it */
  mixer?: Record<string, number>;
  /** the history step of the start: every apply goes back to it first; missing in old starts */
  end?: number;
  /** the orientation OmaRAW opens the frame with (develop.crop.orientation) */
  orientation: number;
  /** the frame carried its own crop or levelling from OmaRAW: an edit without geometry leaves them */
  ownGeometry: boolean;
  at: string;
}

/** OmaRAW's flip orientations in quarter turns clockwise. */
export const CLOCKWISE = [0, 5, 3, 6];

export function readStart(inspect: any, at: string): Start {
  const value = (op: string, field: string, off: number) => {
    const p = param(inspect, op, field);
    return p && p.enabled ? p.value : off;
  };
  const mixer: Record<string, number> = {};
  for (const c of COLORS) for (const [k, none] of [["hue", 0], ["sat", 1], ["bright", 1]] as const) mixer[`${k}_${c}`] = value("colorequal", `${k}_${c}`, none);
  const o = Number(inspect?.develop?.crop?.orientation);
  const end = Number(inspect?.develop?.historyEnd);
  return {
    exposure: value("exposure", "exposure", 0),
    contrast: value("sigmoid", "middle_grey_contrast", 1.5),
    chroma: value("colorbalancergb", "chroma_global", 0),
    temp: value("channelmixerrgb", "temperature", 5000),
    tint: value("channelmixerrgb", "tint", 0),
    vibrance: value("colorbalancergb", "vibrance", 0),
    mixer,
    end: Number.isInteger(end) ? end : undefined,
    orientation: Number.isInteger(o) ? o : 0,
    ownGeometry: inspect?.develop?.crop?.enabled === true || (param(inspect, "ashift", "rotation")?.enabled === true && param(inspect, "ashift", "rotation")!.value !== 0),
    at,
  };
}

/** The start as the page needs it: what the base copy was rendered with. */
export const baseOf = (s: Start): Base => ({ temp: s.temp ?? 5000, tint: s.tint ?? 0, contrast: s.contrast, chroma: s.chroma, vibrance: s.vibrance ?? 0 });

const round = (v: number, n = 4) => Number(v.toFixed(n));

/** OmaRAW's orientation after the edit's quarter turns; null when the frame is mirrored and cannot be turned here. */
export function orientationOf(e: Edit, s: Start): number | null {
  const at = CLOCKWISE.indexOf(s.orientation);
  return e.turn === 0 ? s.orientation : at < 0 ? null : CLOCKWISE[(at + e.turn) % 4];
}

/** Film tables OmaRAW knows: "fuji:<name>", or "film:<name>" for those of site/films.json → the .cube path it selects them by. */
export function lookPaths(dir: string): Record<string, string> {
  if (!existsSync(dir)) return {};
  const out: Record<string, string> = {};
  for (const f of readdirSync(dir)) {
    const m = f.match(/^(.+?)_sRGB--[0-9a-f]+\.cube$/);
    if (m) out[lookKey(m[1])] = join(dir, f);
  }
  return out;
}

export const LOOKS_DIR = join(homedir(), ".local/share/omaraw/omaraw/creative-profiles");

/**
 * The OmaRAW operations for an edit. With a start that knows its history step the frame
 * goes back to it first, so an edit replaces the last one and a control set back to zero
 * leaves the module as the start had it. An old start (no step) sets the three values
 * and the geometry the first version of the site moved, as it did then.
 */
export function plan(e: Edit, s: Start, out: string, edge: number, looks: Record<string, string> = {}): Op[] {
  const b = baseOf(s);
  const v = toOmaraw(e, b);
  const legacy = s.end === undefined;
  const ops: Op[] = [];
  const set = (op: string, field: string, value: number) => ops.push({ op: "engine.setParam", args: [op, field, value] });
  if (!legacy) ops.push({ op: "engine.jumpHistory", args: [s.end!] });
  if (e.look?.key.startsWith("preset:")) ops.push({ op: "catalog.applyPreset", args: [e.look.key.slice(7)] });
  const geometry = e.turn !== 0 || e.angle !== 0 || e.crop !== null || (legacy && !s.ownGeometry);
  if (geometry) {
    const crop = e.crop ? [e.crop.l, e.crop.t, e.crop.r, e.crop.b] : [0, 0, 1, 1];
    set("flip", "orientation", orientationOf(e, s) ?? s.orientation);
    set("ashift", "cropmode", 2);
    set("ashift", "rotation", round(-e.angle, 2));
    ops.push({ op: "engine.setCrop", args: [...crop, -1, -1] });
  }
  if (e.temp !== 0 || e.tint !== 0) {
    set("channelmixerrgb", "temperature", v.temperature);
    set("channelmixerrgb", "tint", v.tint);
  }
  if (e.exposure !== 0 || legacy) set("exposure", "exposure", round(s.exposure + v.exposure));
  if (e.contrast !== 0 || legacy) set("sigmoid", "middle_grey_contrast", v.contrast);
  if (v.zones.some((z) => z !== 0)) ZONES.forEach((z, i) => set("toneequal", z, v.zones[i]));
  if (e.texture !== 0) set("diffuse", "texture", v.texture);
  if (e.clarity !== 0) set("bilat", "detail", v.clarity);
  if (e.dehaze !== 0) set("hazeremoval", "strength", v.dehaze);
  if (e.vibrance !== 0) set("colorbalancergb", "vibrance", v.vibrance);
  if ((e.saturation !== 0 && e.scale !== 3) || legacy) set("colorbalancergb", "chroma_global", v.chroma);
  if (v.saturation !== 0) set("colorbalancergb", "saturation_global", v.saturation);
  if (v.primaries) (["red", "green", "blue"] as const).forEach((c, i) => (set("primaries", `${c}_hue`, v.primaries![i][0]), set("primaries", `${c}_purity`, v.primaries![i][1])));
  if (v.mixer) {
    if (!s.mixer) throw new Error("the start's colour equalizer is not read yet");
    COLORS.forEach((c, i) => {
      if (!e.mixer?.[c]) return;
      set("colorequal", `hue_${c}`, round(s.mixer![`hue_${c}`] + v.mixer!.hue[i]));
      set("colorequal", `sat_${c}`, round(Math.min(2, s.mixer![`sat_${c}`] * v.mixer!.sat[i])));
      set("colorequal", `bright_${c}`, round(Math.min(2, s.mixer![`bright_${c}`] * v.mixer!.bright[i])));
    });
  }
  if (v.shadowTint !== 0) {
    set("omarawgrade", "lift_H", v.shadowTint > 0 ? 320 : 140);
    set("omarawgrade", "lift_C", round(Math.abs(v.shadowTint) * 0.03));
  }
  if (v.curve) {
    ops.push({ op: "engine.setCurveLinked", args: [v.curve.linked] });
    v.curve.points.forEach((p, ch) => ops.push({ op: "engine.setCurve", args: [ch, p.map((q) => q[0]), p.map((q) => q[1]), 2] }));
  }
  if (e.vignette !== 0) set("vignette", "brightness", v.vignette);
  if (v.halation !== 0) {
    for (const [k, x] of Object.entries(HALATION)) set("omarawhalation", k, x);
    set("omarawhalation", "strength", v.halation);
  }
  if (e.grain !== 0) set("grain", "strength", v.grain);
  if (e.look && !e.look.key.startsWith("preset:")) {
    const key = e.look.key.startsWith("builtin:") ? e.look.key : looks[e.look.key];
    if (!key) throw new Error(`no film table ${e.look.key} in ${LOOKS_DIR}`);
    ops.push({ op: "engine.selectCreativeProfile", args: [key] });
    set("omarawprofile", "amount", e.look.amount);
  }
  ops.push({ op: "engine.exportJpeg", args: [out, edge, 92] });
  return ops;
}

/** What the base copy on the site is rendered from: the start, the whole frame, no site edit. */
export function basePlan(s: Start | undefined, out: string, edge: number): Op[] {
  const ops: Op[] = [];
  if (s?.end !== undefined) ops.push({ op: "engine.jumpHistory", args: [s.end] });
  else if (s) {
    ops.push({ op: "engine.setParam", args: ["exposure", "exposure", s.exposure] });
    ops.push({ op: "engine.setParam", args: ["sigmoid", "middle_grey_contrast", s.contrast] });
    ops.push({ op: "engine.setParam", args: ["colorbalancergb", "chroma_global", s.chroma] });
    ops.push({ op: "engine.setParam", args: ["flip", "orientation", s.orientation] });
  }
  ops.push({ op: "engine.setParam", args: ["ashift", "rotation", 0] });
  ops.push({ op: "engine.setCrop", args: [0, 0, 1, 1, -1, -1] });
  ops.push({ op: "engine.exportJpeg", args: [out, edge, 90] });
  return ops;
}

export function startsPath(state: string): string {
  return join(state, "site-starts.json");
}

export function readStarts(path: string): Record<string, Start> {
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
}

export function writeStarts(path: string, starts: Record<string, Start>): void {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(`${path}.tmp`, JSON.stringify(starts, null, 2) + "\n");
  renameSync(`${path}.tmp`, path);
}

export interface ApplyDeps {
  pending: () => Promise<EditRow[]>;
  inspect: (id: number) => any;
  /** OmaRAW apply on one frame; returns the results */
  apply: (id: number, ops: Op[]) => { ok: boolean; results: any[] };
  snapshot: (id: number, name: string) => void;
  /** make <id>-r.jpg and <id>-rs.jpg from the export, upload them, mark the edit applied; returns the version */
  publish: (row: EditRow, exported: string) => Promise<string>;
  starts: Record<string, Start>;
  saveStarts: () => void;
  /** a frame of a family album: where its full-size render goes; the site's copy is then made of it, one render instead of two */
  full?: (id: number) => string | undefined;
  shrink?: (from: string, to: string, edge: number) => void;
  /** film tables by key, lookPaths(LOOKS_DIR) */
  looks?: Record<string, string>;
  dir: string;
  now: () => Date;
  out: (line: string) => void;
}

/**
 * A start kept by the first version of the site knows no history step: put the frame
 * back to it (the three values and the geometry that version moved), then the history
 * step the frame is at is the start's.
 */
export function upgradeStart(s: Start, deps: Pick<ApplyDeps, "apply" | "inspect">, id: number): Start | null {
  const ops: Op[] = [
    { op: "engine.setParam", args: ["exposure", "exposure", s.exposure] },
    { op: "engine.setParam", args: ["sigmoid", "middle_grey_contrast", s.contrast] },
    { op: "engine.setParam", args: ["colorbalancergb", "chroma_global", s.chroma] },
  ];
  if (!s.ownGeometry)
    ops.push(
      { op: "engine.setParam", args: ["flip", "orientation", s.orientation] },
      { op: "engine.setParam", args: ["ashift", "rotation", 0] },
      { op: "engine.setCrop", args: [0, 0, 1, 1, -1, -1] },
    );
  const a = deps.apply(id, ops);
  if (!a.ok || a.results.some((r: any) => r?.ok === false)) return null;
  const now = readStart(deps.inspect(id), s.at);
  return now.end === undefined ? null : { ...s, temp: now.temp, tint: now.tint, vibrance: now.vibrance, mixer: now.mixer, end: now.end };
}

export async function applyEdits(deps: ApplyDeps, only?: number[]): Promise<number> {
  const rows = (await deps.pending()).filter((r) => !only || only.includes(r.id));
  if (!rows.length) {
    deps.out("no edit waits on the site");
    return 0;
  }
  mkdirSync(deps.dir, { recursive: true });
  let done = 0;
  for (const row of rows) {
    const key = String(row.id);
    if (!deps.starts[key]) {
      deps.snapshot(row.id, "site: before the first edit");
      deps.starts[key] = readStart(deps.inspect(row.id), deps.now().toISOString());
      deps.saveStarts();
    }
    if (deps.starts[key].end === undefined) {
      const up = upgradeStart(deps.starts[key], deps, row.id);
      if (!up) {
        deps.out(`  #${row.id}: could not put the frame back to its start — left waiting`);
        continue;
      }
      deps.starts[key] = up;
      deps.saveStarts();
    }
    if (row.edit.mixer && !deps.starts[key].mixer) {
      // a start kept before the mixer existed: go back to it once and read its equalizer
      const back = deps.apply(row.id, [{ op: "engine.jumpHistory", args: [deps.starts[key].end!] }]);
      if (!back.ok || back.results.some((r: any) => r?.ok === false)) {
        deps.out(`  #${row.id}: could not go back to the frame's start — left waiting`);
        continue;
      }
      deps.starts[key] = { ...deps.starts[key], mixer: readStart(deps.inspect(row.id), "").mixer };
      deps.saveStarts();
    }
    const s = deps.starts[key];
    if (row.edit.turn && !CLOCKWISE.includes(s.orientation)) deps.out(`  #${row.id}: mirrored frame (orientation ${s.orientation}), the turn is left out`);
    const exported = join(deps.dir, `${row.id}-export.jpg`);
    const full = deps.full?.(row.id), render = full ?? exported;
    let ops: Op[];
    try {
      ops = plan(row.edit, s, render, full ? 0 : 2400, deps.looks);
    } catch (e) {
      deps.out(`  #${row.id}: ${(e as Error).message} — left waiting`);
      continue;
    }
    rmSync(exported, { force: true });
    rmSync(render, { force: true });
    const a = deps.apply(row.id, ops);
    const bad = a.results.filter((r: any) => r?.ok === false);
    if (!a.ok || bad.length || !existsSync(render)) {
      deps.out(`  #${row.id}: OmaRAW refused ${bad.map((r: any) => `${r.op}: ${r.error ?? "?"}`).join("; ") || "the edit"} — left waiting`);
      continue;
    }
    if (full) deps.shrink!(full, exported, 2400);
    const rv = await deps.publish(row, exported);
    deps.out(`  #${row.id}: ${describe(NO_EDIT, row.edit)} → render ${rv}`);
    done++;
  }
  deps.out(`edits carried into the RAF: ${done} of ${rows.length}`);
  return done;
}
