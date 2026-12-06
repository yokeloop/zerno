// The pure parts of zerno series: what a frame already carries, the 4:5 rectangle,
// the split into posts, the names, the dates and the captions.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { captionProblems, postCaption } from "../src/series/captions.ts";
import { planDates } from "../src/series/dates.ts";
import { cropRect, ownEdits } from "../src/series/edit.ts";
import { chunkFrames, frameName, orderFrames } from "../src/series/split.ts";

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8"));
const round = (r: Record<string, number>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Math.round(v * 10_000) / 10_000]));

test("ownEdits: a frame nobody edited carries nothing", () => {
  assert.deepEqual(ownEdits(fixture("series-inspect-plain.json")), { crop: false, horizon: false, grain: false, sharpen: false });
});

test("ownEdits: crop, rotation, grain and sharpening are found by content", () => {
  assert.deepEqual(ownEdits(fixture("series-inspect-edited.json")), { crop: true, horizon: true, grain: true, sharpen: true });
});

test("ownEdits: a row switched off does not count", () => {
  const a = fixture("series-inspect-plain.json");
  const row = a.develop.params.find((p: any) => p.op === "ashift" && p.field === "rotation");
  row.value = 2;
  row.enabled = false;
  assert.equal(ownEdits(a).horizon, false);
});

test("cropRect: portrait and landscape frames", () => {
  assert.deepEqual(round(cropRect(5152, 7728, 0.5, 0.5, 1)), { left: 0, top: 0.0833, right: 1, bottom: 0.9167 });
  assert.deepEqual(round(cropRect(7728, 5152, 0.5, 0.5, 1)), { left: 0.2333, top: 0, right: 0.7667, bottom: 1 });
});

test("cropRect: a centre near the edge stays inside the frame", () => {
  assert.equal(cropRect(7728, 5152, 0.05, 0.5, 1).left, 0);
  const full = cropRect(7728, 5152, 0.5, 0.5, 1);
  const half = cropRect(7728, 5152, 0.5, 0.5, 0.5);
  assert.ok(Math.abs((half.right - half.left) * 2 - (full.right - full.left)) < 1e-9);
  assert.ok(Math.abs((half.bottom - half.top) * 2 - (full.bottom - full.top)) < 1e-9);
});

test("chunkFrames: 25 frames make 10, 10 and 5", () => {
  const n = (k: number) => Array.from({ length: k }, (_, i) => i);
  assert.deepEqual(chunkFrames(n(25)).map((c) => c.length), [10, 10, 5]);
  assert.deepEqual(chunkFrames(n(10)).map((c) => c.length), [10]);
  assert.deepEqual(chunkFrames(n(0)), []);
});

test("orderFrames: capture time, then id", () => {
  const rows = [
    { id: 3, capturedIso: "2026-12-05T10:00:01" },
    { id: 2, capturedIso: "2026-12-05T10:00:00" },
    { id: 1, capturedIso: "2026-12-05T10:00:01" },
  ];
  assert.deepEqual(orderFrames(rows).map((r) => r.id), [2, 1, 3]);
});

test("frameName: position and lower-case name", () => {
  assert.equal(frameName(3, "DSCF0001.RAF"), "03-dscf0001.jpg");
  assert.equal(frameName(10, "DSCF0002.RAF"), "10-dscf0002.jpg");
});

test("planDates: the day after the last taken date", () => {
  assert.deepEqual(planDates(["2026-12-12", "2026-12-09"], "2026-12-06", 3), ["2026-12-13", "2026-12-14", "2026-12-15"]);
  assert.deepEqual(planDates([], "2026-12-06", 2), ["2026-12-07", "2026-12-08"]);
  assert.deepEqual(planDates(["2026-12-01"], "2026-12-06", 1), ["2026-12-07"]);
  assert.deepEqual(planDates(["2026-12-30"], "2026-12-06", 2), ["2026-12-31", "2027-01-01"]);
});

test("captionProblems: empty, two lines, emoji, Cyrillic", () => {
  assert.deepEqual(captionProblems("A tram at dusk, Lisbon"), []);
  assert.deepEqual(captionProblems("   "), ["empty"]);
  assert.deepEqual(captionProblems("One\nTwo"), ["more than one line"]);
  assert.deepEqual(captionProblems("Sunset 🌅"), ["emoji"]);
  assert.deepEqual(captionProblems("Закат"), ["not English: Cyrillic letters"]);
});

test("postCaption: numbered lines", () => {
  assert.equal(postCaption(["A tram", "A bridge"]), "1. A tram\n2. A bridge");
});
