// zerno series build: the agent's horizon and crop, grain and sharpening written
// into the catalog after a snapshot of each frame, every value read back, the
// final frames and a contact sheet per post. A field the frame already carries
// is never written. Nothing is kept before the photographer's yes.

import { mkdirSync } from "node:fs";
import { basename, join } from "node:path";
import { checkCaption, checkFrames } from "../checks.ts";
import type { Op } from "../omaraw.ts";
import { postCaption } from "./captions.ts";
import { readDecisions } from "./decisions.ts";
import type { SeriesDeps } from "./deps.ts";
import { cropRect, ownEdits, param, type Field } from "./edit.ts";
import { contactSheet, exportFinal } from "./export.ts";
import { readRun, writeRun, type Run } from "./run.ts";
import { listPicks } from "./picks.ts";
import { GRAIN, MASTER, SHARPEN_AMOUNT } from "./settings.ts";

const TOLERANCE = 0.001;

export function snapshotName(dir: string): string {
  return `before series ${basename(dir)}`;
}

export function refuseBuild(run: Run): void {
  if (run.state === "kept") throw new Error("this run is kept: its folders exist");
  if (run.state === "built") throw new Error("this run is already built: zerno series keep or zerno series undo");
  if (run.state === "prepared" && run.frames.some((f) => f.snapshot !== null))
    throw new Error("a build stopped on this run: zerno series undo first");
}

interface Planned {
  ops: Op[];
  written: Field[];
  params: [string, string, number, Field][];
  crop: number[] | null;
}

function plan(inspect: any, own: ReturnType<typeof ownEdits>, rotation: number, crop: { x: number; y: number; size: number }): Planned {
  const p: Planned = { ops: [], written: [], params: [], crop: null };
  const set = (op: string, field: string, value: number, f: Field) => {
    p.ops.push({ op: "engine.setParam", args: [op, field, value] });
    p.params.push([op, field, value, f]);
  };
  if (!own.crop && !own.horizon && rotation !== 0) {
    set("ashift", "cropmode", 2, "horizon");
    set("ashift", "rotation", rotation, "horizon");
    p.written.push("horizon");
  }
  if (!own.crop) {
    const c = inspect?.develop?.crop ?? {};
    const r = cropRect(Number(c.origW), Number(c.origH), crop.x, crop.y, crop.size);
    p.crop = [r.left, r.top, r.right, r.bottom];
    p.ops.push({ op: "engine.setCrop", args: [...p.crop, 4, 5] });
    p.written.push("crop");
  }
  if (!own.grain) {
    set("grain", "strength", GRAIN.strength, "grain");
    set("grain", "scale", GRAIN.scale, "grain");
    p.written.push("grain");
  }
  if (!own.sharpen) {
    set("sharpen", "amount", SHARPEN_AMOUNT, "sharpen");
    p.written.push("sharpen");
  }
  return p;
}

/** The field whose written value OmaRAW did not take, or null. */
function missed(inspect: any, p: Planned): Field | null {
  for (const [op, field, value, f] of p.params) {
    const got = param(inspect, op, field);
    if (!got || !got.enabled || Math.abs(got.value - value) > TOLERANCE) return f;
  }
  if (p.crop) {
    const c = inspect?.develop?.crop ?? {};
    const got = [c.cx, c.cy, c.cw, c.ch].map(Number);
    if (c.enabled !== true || p.crop.some((v, i) => !(Math.abs(got[i] - v) <= TOLERANCE))) return "crop";
  }
  return null;
}

const WRITTEN_WORD: Record<Field, string> = { horizon: "horizon", crop: "crop", grain: "grain", sharpen: "sharpening" };

export function build(deps: SeriesDeps, dir: string): boolean {
  const run = readRun(dir);
  refuseBuild(run);
  const decisions = readDecisions(dir, run);
  const now = new Set(listPicks(deps, run.filter).map((r) => r.id));
  const was = new Set(run.frames.map((f) => f.id));
  if (now.size !== was.size || [...was].some((id) => !now.has(id))) throw new Error("the picks changed since prepare: run zerno series prepare again");
  // A rebuild after undo starts clean: a build that stops leaves the run prepared with
  // its snapshots, which refuseBuild and undo both see.
  run.state = "prepared";
  for (const f of run.frames) Object.assign(f, { written: [], snapshot: null, historyBefore: null, historyAfter: null });
  writeRun(dir, run);
  mkdirSync(join(dir, "master"), { recursive: true });
  let ok = true;
  for (const f of run.frames) {
    const d = decisions.frames[String(f.id)];
    const inspect = deps.catalog.inspect(f.id);
    const own = ownEdits(inspect);
    const rotation = d.rotation ?? 0;
    const p = plan(inspect, own, rotation, d.crop ?? { x: 0.5, y: 0.5, size: 1 });
    const master = join(dir, "master", f.name);
    const exportOp: Op = { op: "engine.exportJpeg", args: [master, MASTER.edge, MASTER.quality] };
    if (p.ops.length) {
      const snap = deps.catalog.apply(f.id, [
        { op: "catalog.saveSnapshot", args: [f.id, snapshotName(dir)] },
        { op: "catalog.snapshots", args: [f.id] },
      ]);
      const id = snap.results[0]?.result;
      const rows = Array.isArray(snap.results[1]?.result) ? (snap.results[1].result as { id: unknown; historyEnd: unknown }[]) : [];
      const row = rows.find((r) => r.id === id);
      if (typeof id !== "number" || typeof row?.historyEnd !== "number") throw new Error(`${f.source}: OmaRAW gave no snapshot with its history position`);
      f.snapshot = id;
      f.historyBefore = row.historyEnd;
      writeRun(dir, run);
      const a = deps.catalog.apply(f.id, [...p.ops, exportOp]);
      f.historyAfter = a.historyEnd;
      f.written = p.written;
      writeRun(dir, run);
      const field = missed(deps.catalog.inspect(f.id), p);
      if (field) throw new Error(`${f.source}: ${field} was not taken by OmaRAW`);
    } else {
      deps.catalog.apply(f.id, [exportOp]);
    }
    const m = deps.identify(join(dir, "master"), f.name);
    if (p.crop) {
      const ratio = m.width / m.height;
      if (ratio < 0.79 || ratio > 0.81) throw new Error(`${f.source}: the crop is not 4:5 (${m.width}x${m.height})`);
    }
    const finalDir = join(dir, "final", String(f.post));
    mkdirSync(finalDir, { recursive: true });
    const quality = exportFinal(deps, master, join(finalDir, f.name));
    const parts = p.written.map((w) => (w === "horizon" ? `horizon ${rotation > 0 ? "+" : ""}${rotation}` : WRITTEN_WORD[w]));
    if (own.crop) parts.push(`crop left as it was (${m.width}x${m.height}), trimmed to 4:5 for the export`);
    if (own.horizon) parts.push("horizon left as it was");
    if (own.grain) parts.push("grain left as it was");
    if (own.sharpen) parts.push("sharpening left as it was");
    deps.out(`${f.name}  ${f.source}  ${parts.join(", ")}  quality ${quality}`);
  }
  const posts = [...new Set(run.frames.map((f) => f.post))];
  const sheets: string[] = [];
  for (const post of posts) {
    const frames = run.frames.filter((f) => f.post === post);
    const finalDir = join(dir, "final", String(post));
    const caption = postCaption(frames.map((f) => decisions.frames[String(f.id)].caption.trim()));
    const report = checkFrames(
      frames.map((f) => deps.identify(finalDir, f.name)),
      [],
    );
    const cr = checkCaption(caption);
    for (const e of [...report.errors, ...cr.errors]) {
      deps.out(`  ERROR: post ${post}: ${e}`);
      ok = false;
    }
    const sheet = join(dir, `sheet-${post}.jpg`);
    contactSheet(
      deps,
      frames.map((f) => join(finalDir, f.name)),
      sheet,
    );
    sheets.push(sheet);
  }
  run.series = decisions.series;
  run.slug = decisions.slug;
  for (const f of run.frames) f.caption = decisions.frames[String(f.id)].caption.trim();
  run.state = "built";
  writeRun(dir, run);
  for (const s of sheets) deps.out(`sheet: ${s}`);
  deps.out("nothing is kept yet: zerno series keep after the photographer's yes, zerno series undo after a no");
  return ok;
}
