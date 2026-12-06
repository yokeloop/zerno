// zerno series prepare against a made-up catalog: the split, the previews, and
// the frames that keep the photographer's own edit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { prepare } from "../src/series/prepare.ts";
import { latestRun, readRun, writeRun } from "../src/series/run.ts";
import { fakeCatalog, fakeDeps, rows25 } from "./series-helpers.ts";

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8"));

const plainAll = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, fixture("series-inspect-plain.json")]));

test("prepare: no frame picked says so and writes nothing", () => {
  const root = mkdtempSync(join(tmpdir(), "zerno-"));
  const cat = fakeCatalog([], {});
  const deps = fakeDeps(root, cat);
  assert.equal(prepare(deps, {}), true);
  assert.deepEqual(deps.lines, ["no frame picked: nothing to do"]);
  assert.deepEqual(cat.calls, []);
  assert.equal(existsSync(join(root, "_series")), false);
});

test("prepare: 25 picks are split 10, 10 and 5 in capture order", () => {
  const root = mkdtempSync(join(tmpdir(), "zerno-"));
  const deps = fakeDeps(root, fakeCatalog(rows25(), plainAll(25)));
  prepare(deps, {});
  const run = readRun(latestRun(root)!);
  assert.equal(run.state, "prepared");
  assert.equal(run.frames.length, 25);
  assert.deepEqual(run.frames.map((f) => f.id), Array.from({ length: 25 }, (_, i) => 25 - i));
  assert.deepEqual(run.frames.map((f) => f.post), [...Array(10).fill(1), ...Array(10).fill(2), ...Array(5).fill(3)]);
  assert.equal(run.frames[0].name, "01-dscf0025.jpg");
  assert.equal(run.frames[10].name, "01-dscf0015.jpg");
  assert.equal(run.frames[24].name, "05-dscf0001.jpg");
  assert.deepEqual(deps.lines.slice(25, 28), ["post 1: 10 frames", "post 2: 10 frames", "post 3: 5 frames"]);
});

test("prepare: only previews are sent to the catalog", () => {
  const root = mkdtempSync(join(tmpdir(), "zerno-"));
  const cat = fakeCatalog(rows25(), plainAll(25));
  prepare(fakeDeps(root, cat), {});
  assert.equal(cat.calls.length, 25);
  for (const c of cat.calls) {
    assert.deepEqual(c.ops.map((o) => o.op), ["engine.exportJpeg"]);
    assert.ok(String((c.ops[0].args as unknown[])[0]).includes(join("_series")));
  }
  assert.ok((cat.calls[0].ops[0].args as unknown[])[0]!.toString().endsWith(join("preview", "01-dscf0025.jpg")));
});

test("prepare: a frame with a crop gets null in decisions.json", () => {
  const root = mkdtempSync(join(tmpdir(), "zerno-"));
  const rows = rows25().slice(0, 2);
  const deps = fakeDeps(root, fakeCatalog(rows, { 1: fixture("series-inspect-edited.json"), 2: fixture("series-inspect-plain.json") }));
  prepare(deps, {});
  const dir = latestRun(root)!;
  const run = readRun(dir);
  const edited = run.frames.find((f) => f.id === 1)!;
  assert.equal(edited.own.crop, true);
  const decisions = JSON.parse(readFileSync(join(dir, "decisions.json"), "utf8"));
  assert.equal(decisions.frames["1"].rotation, null);
  assert.equal(decisions.frames["1"].crop, null);
  assert.deepEqual(decisions.frames["2"], { rotation: 0, crop: { x: 0.5, y: 0.5, size: 1 }, caption: "" });
  const line = deps.lines.find((l) => l.includes("DSCF0001.RAF"))!;
  assert.ok(line.endsWith("kept: crop, horizon, grain, sharpen"), line);
  assert.equal(readdirSync(join(root, "_series")).length, 1);
});

test("prepare: a built run that is neither kept nor undone refuses a new run", () => {
  const root = mkdtempSync(join(tmpdir(), "zerno-"));
  const deps = fakeDeps(root, fakeCatalog(rows25().slice(0, 1), plainAll(1)));
  prepare(deps, {});
  const dir = latestRun(root)!;
  writeRun(dir, { ...readRun(dir), state: "built" });
  assert.throws(() => prepare(deps, {}), new RegExp(`the run ${basename(dir)} is built: zerno series keep or zerno series undo first`));
  assert.equal(readdirSync(join(root, "_series")).length, 1);
});

test("prepare: a prepare that stopped does not block the next one", () => {
  const root = mkdtempSync(join(tmpdir(), "zerno-"));
  const cat = fakeCatalog(rows25().slice(0, 2), plainAll(2));
  const deps = fakeDeps(root, cat);
  const realApply = cat.apply;
  let n = 0;
  cat.apply = (id, ops) => {
    if (++n === 2) throw new Error("OmaRAW is open");
    return realApply(id, ops);
  };
  assert.throws(() => prepare(deps, {}), /OmaRAW is open/);
  cat.apply = realApply;
  deps.now = () => new Date("2026-12-06T05:01:00Z");
  assert.equal(prepare(deps, {}), true);
  assert.equal(readdirSync(join(root, "_series")).length, 2);
  assert.equal(readRun(latestRun(root)!).frames.length, 2);
});
