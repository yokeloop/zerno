// zerno series build against a made-up catalog: the order of the writes, the
// photographer's own fields left alone, the refusals before any write, the sheets.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "../src/series/build.ts";
import { fitQuality } from "../src/series/export.ts";
import { prepare } from "../src/series/prepare.ts";
import { latestRun, readRun } from "../src/series/run.ts";
import { fakeCatalog, fakeDeps, rows25, type FakeCatalog } from "./series-helpers.ts";

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8"));

/** A prepared run of the given frames with filled decisions; returns its folder. */
export function preparedRun(rows: ReturnType<typeof rows25>, inspects: Record<number, any>, edit?: (d: any) => void) {
  const root = mkdtempSync(join(tmpdir(), "zerno-"));
  const cat = fakeCatalog(rows, inspects);
  const deps = fakeDeps(root, cat);
  prepare(deps, {});
  const dir = latestRun(root)!;
  const path = join(dir, "decisions.json");
  const d = JSON.parse(readFileSync(path, "utf8"));
  d.series = "Check";
  d.slug = "check";
  for (const [id, e] of Object.entries<any>(d.frames)) {
    e.caption = `Frame ${id} by the sea`;
    if (e.rotation !== null) e.rotation = 1.5;
    if (e.crop) e.crop = { x: 0.5, y: 0.4, size: 0.9 };
  }
  edit?.(d);
  writeFileSync(path, JSON.stringify(d));
  cat.calls.length = 0;
  deps.lines.length = 0;
  deps.execs.length = 0;
  return { root, dir, cat, deps };
}

const plain = () => fixture("series-inspect-plain.json");
const opsOf = (cat: FakeCatalog, id: number) => cat.calls.filter((c) => c.id === id).flatMap((c) => c.ops);
const names = (ops: { op: string; args?: unknown }[]) => ops.map((o) => (o.op === "engine.setParam" ? `${o.op}:${(o.args as string[])[0]}` : o.op));

test("fitQuality: the first quality under the limit", () => {
  const sizes: Record<number, number> = { 98: 1_600_000, 96: 1_600_000, 94: 1_400_000 };
  assert.equal(fitQuality((q) => sizes[q] ?? 1_000_000), 94);
  assert.throws(() => fitQuality(() => 2_000_000), { message: "still over 1.45 MB at quality 70" });
});

test("build: a plain frame gets the snapshot first, then rotation, crop, grain and sharpening", () => {
  const { dir, cat, deps } = preparedRun(rows25().slice(0, 1), { 1: plain() });
  assert.equal(build(deps, dir), true);
  const calls = cat.calls.filter((c) => c.id === 1);
  assert.deepEqual(names(calls[0].ops), ["catalog.saveSnapshot", "catalog.snapshots"]);
  assert.deepEqual(names(calls[1].ops), [
    "engine.setParam:ashift",
    "engine.setParam:ashift",
    "engine.setCrop",
    "engine.setParam:grain",
    "engine.setParam:grain",
    "engine.setParam:sharpen",
    "engine.exportJpeg",
  ]);
  assert.deepEqual(calls[1].ops[1].args, ["ashift", "rotation", 1.5]);
  const run = readRun(dir);
  const f = run.frames[0];
  assert.equal(run.state, "built");
  assert.equal(f.historyBefore, 11);
  assert.equal(f.historyAfter, 17);
  assert.deepEqual(f.written, ["horizon", "crop", "grain", "sharpen"]);
  assert.equal(f.caption, "Frame 1 by the sea");
  assert.ok(deps.lines[0].includes("horizon +1.5, crop, grain, sharpening"), deps.lines[0]);
});

test("build: the photographer's crop is left as it was", () => {
  const cropped = plain();
  Object.assign(cropped.develop.crop, { cx: 0.1, cy: 0.1, cw: 0.9, ch: 0.9, enabled: true });
  const { dir, cat, deps } = preparedRun(rows25().slice(0, 1), { 1: cropped });
  build(deps, dir);
  const ops = opsOf(cat, 1);
  assert.ok(!ops.some((o) => o.op === "engine.setCrop"));
  assert.ok(!ops.some((o) => o.op === "engine.setParam" && (o.args as string[])[0] === "ashift"));
  assert.ok(deps.lines[0].includes("crop left as it was"), deps.lines[0]);
  assert.deepEqual(readRun(dir).frames[0].written, ["grain", "sharpen"]);
});

test("build: a frame cropped after prepare is still left alone", () => {
  const { dir, cat, deps } = preparedRun(rows25().slice(0, 1), { 1: plain() });
  assert.equal(readRun(dir).frames[0].own.crop, false);
  Object.assign(cat.states.get(1).develop.crop, { cx: 0.2, cy: 0.2, cw: 0.8, ch: 0.8, enabled: true });
  build(deps, dir);
  assert.ok(!opsOf(cat, 1).some((o) => o.op === "engine.setCrop"));
  assert.deepEqual(cat.states.get(1).develop.crop.cx, 0.2);
});

test("build: a frame with all four fields gets no snapshot", () => {
  const { dir, cat, deps } = preparedRun(rows25().slice(0, 1), { 1: fixture("series-inspect-edited.json") });
  build(deps, dir);
  assert.deepEqual(names(opsOf(cat, 1)), ["engine.exportJpeg"]);
  const f = readRun(dir).frames[0];
  assert.equal(f.snapshot, null);
  assert.deepEqual(f.written, []);
});

test("build: changed picks refuse before any write", () => {
  const rows = rows25().slice(0, 3);
  const { root, dir, deps } = preparedRun(rows, { 1: plain(), 2: plain(), 3: plain() });
  const fewer = fakeCatalog(rows.slice(0, 2), { 1: plain(), 2: plain(), 3: plain() });
  const d = { ...deps, root, catalog: fewer };
  assert.throws(() => build(d, dir), /picks changed/);
  assert.deepEqual(fewer.calls, []);
  assert.equal(readRun(dir).state, "prepared");
});

test("build: a caption with an emoji refuses before any write", () => {
  const { dir, cat, deps } = preparedRun(rows25().slice(0, 2), { 1: plain(), 2: plain() }, (d) => {
    d.frames["2"].caption = "Sunset 🌅";
  });
  assert.throws(
    () => build(deps, dir),
    (e: unknown) => (e as Error).message.includes("DSCF0002.RAF: caption emoji"),
  );
  assert.deepEqual(cat.calls, []);
});

test("build: 25 frames give three sheets", () => {
  const inspects = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [i + 1, plain()]));
  const { dir, deps } = preparedRun(rows25(), inspects);
  assert.equal(build(deps, dir), true);
  const montage = deps.execs.filter((e) => e.cmd === "montage");
  assert.equal(montage.length, 3);
  assert.deepEqual(
    montage.map((m) => m.args.filter((a) => a.endsWith(".jpg") && a.includes("final")).length),
    [10, 10, 5],
  );
  assert.ok(montage[2].args.at(-1)!.endsWith("sheet-3.jpg"));
});
