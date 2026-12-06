// zerno series keep and undo: the draft folders and the manifest after a yes,
// the frames returned after a no, and the refusals.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "../src/series/build.ts";
import { keep } from "../src/series/keep.ts";
import { readRun } from "../src/series/run.ts";
import { takenDates } from "../src/series/taken.ts";
import { undo } from "../src/series/undo.ts";
import { emptyPost, writePost, type Post } from "../src/post.ts";
import { preparedRun, rows25 } from "./series-helpers.ts";

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8"));
const plain = () => fixture("series-inspect-plain.json");
const inspects = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, plain()]));

function builtRun(n: number, extra?: Record<number, any>) {
  const r = preparedRun(rows25().slice(0, n), { ...inspects(n), ...extra });
  build(r.deps, r.dir);
  r.cat.calls.length = 0;
  r.deps.lines.length = 0;
  return r;
}

const postDirs = (root: string) => readdirSync(root).filter((n) => /^\d{3}-/.test(n)).sort();

test("keep: 25 frames make three draft folders of 10, 10 and 5 with dates", async () => {
  const r = builtRun(25);
  mkdirSync(join(r.root, "032-x"));
  assert.equal(await keep(r.deps, r.dir), true);
  assert.deepEqual(postDirs(r.root), ["032-x", "033-check-01", "034-check-02", "035-check-03"]);
  const counts = ["033-check-01", "034-check-02", "035-check-03"].map((d) => readdirSync(join(r.root, d)).filter((n) => /^\d{2}-.+\.jpg$/.test(n)).length);
  assert.deepEqual(counts, [10, 10, 5]);
  const post = JSON.parse(readFileSync(join(r.root, "033-check-01", "post.json"), "utf8"));
  assert.equal(post.status, "draft");
  assert.equal(post.slug, "check-01");
  assert.equal(post.series, "Check");
  assert.equal(post.frames.length, 10);
  assert.equal(post.publish_at, undefined);
  const caption = readFileSync(join(r.root, "033-check-01", "caption.txt"), "utf8");
  assert.equal(caption.trimEnd().split("\n").length, 10);
  assert.ok(caption.startsWith("1. Frame 25 by the sea\n"), caption);
  const m = JSON.parse(readFileSync(join(r.root, "series-033-035.json"), "utf8"));
  assert.deepEqual(m.posts.map((p: any) => p.publish_date), ["2026-12-13", "2026-12-14", "2026-12-15"]);
  assert.equal(m.posts[0].publish_at, "2026-12-13T09:20:00Z");
  assert.equal(m.created_at, "2026-12-06T05:00:00Z");
  assert.deepEqual(m.posts[0].frames[0].written, ["horizon", "crop", "grain", "sharpen"]);
  const run = readRun(r.dir);
  assert.equal(run.state, "kept");
  assert.deepEqual(run.folders, ["033-check-01", "034-check-02", "035-check-03"]);
});

test("keep: a run that is not built refuses", async () => {
  const r = preparedRun(rows25().slice(0, 2), inspects(2));
  await assert.rejects(keep(r.deps, r.dir), /nothing to keep: this run is prepared/);
  assert.deepEqual(postDirs(r.root), []);
});

test("keep: a bucket that cannot be read stops before any folder", async () => {
  const r = builtRun(2);
  r.deps.taken = async () => {
    throw new Error("bucket: 403");
  };
  await assert.rejects(keep(r.deps, r.dir), /bucket: 403/);
  assert.deepEqual(postDirs(r.root), []);
  assert.equal(readRun(r.dir).state, "built");
});

test("takenDates: queued posts locally and in the bucket, and earlier manifests", async () => {
  const root = mkdtempSync(join(tmpdir(), "zerno-"));
  const make = (name: string, status: Post["status"], at: string | null): Post => {
    const p = emptyPost(name.slice(0, 3), name.slice(4), null);
    p.status = status;
    p.publish_at = at;
    return p;
  };
  for (const [name, status, at] of [
    ["001-a", "queued", "2026-12-10T09:20:00Z"],
    ["002-b", "draft", "2026-12-25T09:20:00Z"],
  ] as const) {
    mkdirSync(join(root, name));
    writePost(join(root, name), make(name, status, at));
  }
  writeFileSync(join(root, "series-001-002.json"), JSON.stringify({ posts: [{ publish_date: "2026-12-20" }] }));
  const dates = await takenDates(root, async () => [{ post: make("003-c", "queued", "2026-12-12T09:20:00Z") }]);
  assert.deepEqual(dates.sort(), ["2026-12-10", "2026-12-12", "2026-12-20"]);
});

test("undo: every written frame jumps to its history position before the build", () => {
  const r = builtRun(3, { 3: fixture("series-inspect-edited.json") });
  const before = readRun(r.dir).frames;
  assert.equal(undo(r.deps, r.dir), true);
  const jumps = r.cat.calls.filter((c) => c.ops.some((o) => o.op === "engine.jumpHistory"));
  const written = before.filter((f) => f.written.length);
  assert.equal(written.length, 2);
  assert.deepEqual(
    jumps.map((c) => [c.id, (c.ops[0].args as number[])[0]]),
    written.map((f) => [f.id, f.historyBefore]),
  );
  assert.ok(!r.cat.calls.some((c) => c.id === 3));
  for (const f of written) {
    const s = r.cat.states.get(f.id);
    assert.equal(s.develop.historyEnd, f.historyBefore);
    assert.equal(s.develop.crop.enabled, false);
  }
  assert.equal(readRun(r.dir).state, "undone");
});

test("undo: a frame edited after the build is left", () => {
  const r = builtRun(2);
  const f = readRun(r.dir).frames[0];
  r.cat.states.get(f.id).develop.historyEnd = f.historyAfter! + 1;
  assert.equal(undo(r.deps, r.dir), false);
  assert.ok(!r.cat.calls.some((c) => c.id === f.id && c.ops.some((o) => o.op === "engine.jumpHistory")));
  assert.ok(r.deps.lines.includes(`${f.source}: edited after the build, left as it is`), r.deps.lines.join("\n"));
});

test("undo: a kept run refuses", async () => {
  const r = builtRun(2);
  await keep(r.deps, r.dir);
  r.cat.calls.length = 0;
  assert.throws(() => undo(r.deps, r.dir), /this run is kept: its folders exist \(001-check-01\)/);
  assert.deepEqual(r.cat.calls, []);
  assert.ok(existsSync(join(r.root, "001-check-01")));
});

test("undo then a build that stops: undo returns the frame, build refuses", () => {
  const r = builtRun(2);
  assert.equal(undo(r.deps, r.dir), true);
  const realApply = r.cat.apply;
  r.cat.apply = (id, ops) => {
    const a = realApply(id, ops);
    if (id === 1 && ops.some((o) => o.op === "engine.setCrop")) r.cat.states.get(1).develop.crop.enabled = false;
    return a;
  };
  assert.throws(() => build(r.deps, r.dir), /DSCF0001\.RAF: crop was not taken by OmaRAW/);
  const run = readRun(r.dir);
  assert.equal(run.state, "prepared");
  assert.throws(() => build(r.deps, r.dir), /a build stopped on this run: zerno series undo first/);
  r.cat.apply = realApply;
  r.cat.calls.length = 0;
  undo(r.deps, r.dir);
  // frames go in capture order: id 2 first, so id 2 was written before id 1 stopped
  const first = run.frames.find((f) => f.id === 2)!;
  assert.ok(r.cat.calls.some((c) => c.id === 2 && c.ops[0].op === "engine.jumpHistory" && (c.ops[0].args as number[])[0] === first.historyBefore));
  assert.equal(r.cat.states.get(2).develop.historyEnd, first.historyBefore);
});
