// Finding a post by NNN / NNN-slug / path, the next number, and reading an
// older hand-written post.json without losing its fields.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { folderFrames, nextNumber, normalize, resolvePost } from "../src/post.ts";

function root(): string {
  const r = mkdtempSync(join(tmpdir(), "photo-post-"));
  for (const d of ["001-a", "002-road", "010-late", "set-01-x"]) mkdirSync(join(r, d));
  return r;
}

test("nextNumber: max NNN + 1, other folders ignored", () => {
  assert.equal(nextNumber(root()), "011");
  assert.equal(nextNumber(join(tmpdir(), "photo-post-missing")), "001");
});

test("resolvePost: NNN, short number, NNN-slug and a path", () => {
  const r = root();
  assert.equal(resolvePost(r, "002"), join(r, "002-road"));
  assert.equal(resolvePost(r, "2"), join(r, "002-road"));
  assert.equal(resolvePost(r, "010-late"), join(r, "010-late"));
  assert.equal(resolvePost(r, join(r, "001-a")), join(r, "001-a"));
  assert.throws(() => resolvePost(r, "003"), /не найден/);
  assert.throws(() => resolvePost(r, "road"), /не найден/);
});

test("folderFrames: NN-*.jpg in name order, preview.jpg skipped, others stray", () => {
  const d = join(root(), "002-road");
  for (const f of ["02-b.jpg", "01-a.jpg", "preview.jpg", "DSCF1.jpg", "caption.txt"]) writeFileSync(join(d, f), "");
  assert.deepEqual(folderFrames(d), { frames: ["01-a.jpg", "02-b.jpg"], stray: ["DSCF1.jpg"] });
});

test("normalize: 002's hand-written shape gains the new fields and keeps its own", () => {
  const p = normalize(
    {
      number: "002",
      slug: "one-day-road",
      status: "published",
      published_at: "2026-10-19T04:06:49Z",
      instagram: { media_id: "1", permalink: "https://www.instagram.com/p/x/" },
      threads: null,
      frames: ["01-a.jpg"],
      caption_file: "caption.txt",
    },
    "/x/002-one-day-road",
  );
  assert.equal(p.instagram?.published_at, "2026-10-19T04:06:49Z");
  assert.equal(p.instagram?.container_id, null);
  assert.equal(p.published_at, "2026-10-19T04:06:49Z");
  assert.deepEqual(p.history, []);
  assert.equal(p.urls, null);
  assert.equal(p.series, null);
});
