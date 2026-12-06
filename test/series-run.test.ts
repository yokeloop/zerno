// The folder of a run of zerno series: which run a subcommand takes, and run.json
// written and read back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readRun, resolveRun, writeRun, type Run } from "../src/series/run.ts";

const run: Run = {
  state: "prepared",
  created_at: "2026-12-06T05:00:00Z",
  catalog: "/photos/catalog.db",
  filter: ["--flag", "pick"],
  series: "",
  slug: "",
  frames: [
    {
      id: 1,
      source: "DSCF0001.RAF",
      captured: "2026-12-05T10:00:00",
      post: 1,
      name: "01-dscf0001.jpg",
      own: { crop: false, horizon: false, grain: false, sharpen: false },
      written: [],
      caption: "",
      snapshot: null,
      historyBefore: null,
      historyAfter: null,
    },
  ],
  folders: [],
  manifest: null,
};

test("resolveRun: the latest run, a named run, none", () => {
  const root = mkdtempSync(join(tmpdir(), "zerno-"));
  assert.throws(() => resolveRun(root), { message: `no run found in ${join(root, "_series")}: run zerno series prepare first` });
  for (const name of ["20261205-0900", "20261206-1200"]) {
    mkdirSync(join(root, "_series", name), { recursive: true });
    writeFileSync(join(root, "_series", name, "run.json"), "{}");
  }
  assert.equal(resolveRun(root), join(root, "_series", "20261206-1200"));
  assert.equal(resolveRun(root, "20261205-0900"), join(root, "_series", "20261205-0900"));
});

test("writeRun then readRun gives the same run", () => {
  const dir = mkdtempSync(join(tmpdir(), "zerno-"));
  writeRun(dir, run);
  assert.deepEqual(readRun(dir), run);
});
