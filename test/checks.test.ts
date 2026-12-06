// Instagram's limits over made-up frames and captions, and the post.json
// shape checks against a folder name.
import { test } from "node:test";
import assert from "node:assert/strict";
import { captionLength, checkCaption, checkFrames, checkShape, hashtags, type FrameInfo } from "../src/checks.ts";
import { emptyPost } from "../src/post.ts";

const frame = (name: string, w = 1440, h = 1440, extra: Partial<FrameInfo> = {}): FrameInfo => ({
  name,
  format: "JPEG",
  width: w,
  height: h,
  colorspace: "sRGB",
  bytes: 500_000,
  ...extra,
});

test("checkFrames: ten square sRGB JPEGs pass", () => {
  const r = checkFrames(Array.from({ length: 10 }, (_, i) => frame(`${String(i + 1).padStart(2, "0")}-a.jpg`)), []);
  assert.deepEqual(r, { errors: [], warnings: [] });
});

test("checkFrames: count, format, size, width, aspect and stray names are errors", () => {
  assert.match(checkFrames([], []).errors[0], /frames 0/);
  assert.match(checkFrames(Array.from({ length: 11 }, (_, i) => frame(`${i}.jpg`)), []).errors[0], /frames 11/);
  const r = checkFrames(
    [
      frame("01-png.jpg", 1440, 1440, { format: "PNG" }),
      frame("02-big.jpg", 1440, 1440, { bytes: 9 * 1024 * 1024 }),
      frame("03-wide.jpg", 2000, 1000),
      frame("04-tall.jpg", 1080, 1920),
    ],
    ["DSCF1.jpg"],
  );
  assert.equal(r.errors.length, 6);
  assert.ok(r.errors.some((e) => e.startsWith("DSCF1.jpg")));
  assert.ok(r.errors.some((e) => e.includes("04-tall.jpg") && e.includes("4:5")));
});

test("checkFrames: 4:5 and 1.91:1 are inside; a mixed aspect is a warning", () => {
  const r = checkFrames([frame("01-a.jpg", 1080, 1350), frame("02-b.jpg", 1440, 754)], []);
  assert.deepEqual(r.errors, []);
  assert.match(r.warnings[0], /02-b.jpg/);
});

test("hashtags and captionLength count Cyrillic and emoji as one character each", () => {
  assert.deepEqual(hashtags("день #пхукет #x100, #film_look."), ["#пхукет", "#x100", "#film_look"]);
  assert.equal(captionLength("тест 📷"), 6);
});

test("checkCaption: over 2200 characters or 30 hashtags is an error", () => {
  assert.deepEqual(checkCaption("ok #a").errors, []);
  assert.match(checkCaption("я".repeat(2201)).errors[0], /2201/);
  assert.match(checkCaption(Array.from({ length: 31 }, (_, i) => `#t${i}`).join(" ")).errors[0], /hashtags 31/);
  assert.match(checkCaption(null).errors[0], /no caption file/);
});

test("checkShape: a fresh post matches its folder; a wrong number and status are errors", () => {
  const p = emptyPost("003", "one-day-evening", "Set 02");
  p.frames = ["01-a.jpg"];
  assert.deepEqual(checkShape(p, "003-one-day-evening", ["01-a.jpg"]).errors, []);
  const bad = { ...p, number: "004", status: "done" as any };
  const r = checkShape(bad, "003-one-day-evening", ["01-a.jpg"]);
  assert.equal(r.errors.length, 2);
});

test("checkShape: stale frames warn on draft, fail on approved; urls must follow frames", () => {
  const p = emptyPost("003", "x", null);
  p.frames = ["01-a.jpg"];
  assert.match(checkShape(p, "003-x", ["01-a.jpg", "02-b.jpg"]).warnings[0], /upload will update/);
  p.status = "approved";
  assert.match(checkShape(p, "003-x", ["01-a.jpg", "02-b.jpg"]).errors[0], /do not match/);
  p.status = "draft";
  p.urls = ["https://img.example/photo/posts/003-x/02-b.jpg"];
  assert.match(checkShape(p, "003-x", ["01-a.jpg"]).errors[0], /urls/);
});
