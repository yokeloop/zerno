// zerno site apply: the photographer's edits from the site carried into the RAF.
// For each edit that waits: the frame's start (its edit as it was before the site
// first touched it) is read once and kept; the edit is laid over that start, so
// saving the same frame again on the site replaces the last edit instead of piling
// up. Then OmaRAW renders the frame, the render goes to the site as <id>-r.jpg and
// <id>-rs.jpg, and the edit is marked applied. Measured in docs/omaraw-calls.md,
// section 13: flip turns first, ashift levels and cuts the empty corners keeping the
// proportions (a positive OmaRAW angle turns the picture counterclockwise), and
// setCrop takes fractions of the turned and levelled picture.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Op } from "../omaraw.ts";
import { param } from "../series/edit.ts";
import type { Edit, EditRow } from "./store.ts";

export interface Start {
  exposure: number;
  contrast: number;
  chroma: number;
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
  const o = Number(inspect?.develop?.crop?.orientation);
  return {
    exposure: value("exposure", "exposure", 0),
    contrast: value("sigmoid", "middle_grey_contrast", 1.5),
    chroma: value("colorbalancergb", "chroma_global", 0),
    orientation: Number.isInteger(o) ? o : 0,
    ownGeometry: inspect?.develop?.crop?.enabled === true || (param(inspect, "ashift", "rotation")?.enabled === true && param(inspect, "ashift", "rotation")!.value !== 0),
    at,
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
const round = (v: number, n = 4) => Number(v.toFixed(n));

/** The edit as OmaRAW values. Contrast doubles at +100 and halves at -100; saturation moves chroma by up to 0.5. */
export function values(e: Edit, s: Start): { orientation: number | null; rotation: number; crop: [number, number, number, number]; exposure: number; contrast: number; chroma: number } {
  const at = CLOCKWISE.indexOf(s.orientation);
  return {
    orientation: e.turn === 0 ? null : at < 0 ? null : CLOCKWISE[(at + e.turn) % 4],
    rotation: round(-e.angle, 2),
    crop: e.crop ? [e.crop.l, e.crop.t, e.crop.r, e.crop.b] : [0, 0, 1, 1],
    exposure: round(s.exposure + e.exposure),
    contrast: round(clamp(s.contrast * Math.pow(2, e.contrast / 100), 0.1, 10)),
    chroma: round(clamp(s.chroma + (e.saturation / 100) * 0.5, -1, 1)),
  };
}

export function plan(e: Edit, s: Start, out: string, edge: number): Op[] {
  const v = values(e, s);
  const geometry = e.turn !== 0 || e.angle !== 0 || e.crop !== null || !s.ownGeometry;
  return [
    // the geometry is set every time, so a turn or a crop taken back on the site goes back here too
    ...(geometry
      ? [
          { op: "engine.setParam", args: ["flip", "orientation", v.orientation ?? s.orientation] },
          { op: "engine.setParam", args: ["ashift", "cropmode", 2] },
          { op: "engine.setParam", args: ["ashift", "rotation", v.rotation] },
          { op: "engine.setCrop", args: [...v.crop, -1, -1] },
        ]
      : []),
    { op: "engine.setParam", args: ["exposure", "exposure", v.exposure] },
    { op: "engine.setParam", args: ["sigmoid", "middle_grey_contrast", v.contrast] },
    { op: "engine.setParam", args: ["colorbalancergb", "chroma_global", v.chroma] },
    { op: "engine.exportJpeg", args: [out, edge, 92] },
  ];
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
  dir: string;
  now: () => Date;
  out: (line: string) => void;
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
    const s = deps.starts[key];
    if (row.edit.turn && !CLOCKWISE.includes(s.orientation)) deps.out(`  #${row.id}: mirrored frame (orientation ${s.orientation}), the turn is left out`);
    const exported = join(deps.dir, `${row.id}-export.jpg`);
    const a = deps.apply(row.id, plan(row.edit, s, exported, 2400));
    const bad = a.results.filter((r: any) => r?.ok === false);
    if (!a.ok || bad.length || !existsSync(exported)) {
      deps.out(`  #${row.id}: OmaRAW refused ${bad.map((r: any) => `${r.op}: ${r.error ?? "?"}`).join("; ") || "the edit"} — left waiting`);
      continue;
    }
    const v = values(row.edit, s);
    const rv = await deps.publish(row, exported);
    deps.out(
      `  #${row.id}: ${[row.edit.turn ? `turn ${row.edit.turn * 90}°` : "", row.edit.angle ? `horizon ${row.edit.angle > 0 ? "+" : ""}${row.edit.angle}°` : "", row.edit.crop ? "crop" : "", `exposure ${v.exposure}`, `contrast ${v.contrast}`, `chroma ${v.chroma}`].filter(Boolean).join(", ")} → render ${rv}`,
    );
    done++;
  }
  deps.out(`edits carried into the RAF: ${done} of ${rows.length}`);
  return done;
}
