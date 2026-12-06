// The read-only switch: every write command refuses, the read commands and the
// dry runs pass, and the CLI refuses before it reads a config file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { READ_ONLY, refusal } from "../src/readonly.ts";

test("refusal: every write command refuses", () => {
  for (const cmd of ["new", "upload", "preview", "approve", "schedule", "unschedule", "pull"]) {
    for (const flag of [false, true]) {
      const r = refusal(cmd, { dryRun: flag, check: flag });
      assert.ok(r?.endsWith(READ_ONLY), `${cmd} ${flag}: ${r}`);
    }
  }
  assert.ok(refusal("publish", { dryRun: false, check: false })?.endsWith(READ_ONLY));
  assert.ok(refusal("tick", { dryRun: false, check: false })?.endsWith(READ_ONLY));
  assert.ok(refusal("refresh-token", { dryRun: false, check: false })?.endsWith(READ_ONLY));
  assert.equal(refusal("publish", { dryRun: false, check: false }), `publish without --dry-run is off — ${READ_ONLY}`);
});

test("refusal: read commands and dry runs pass", () => {
  for (const cmd of ["check", "queue", "status"]) assert.equal(refusal(cmd, { dryRun: false, check: false }), null);
  assert.equal(refusal("publish", { dryRun: true, check: false }), null);
  assert.equal(refusal("tick", { dryRun: true, check: false }), null);
  assert.equal(refusal("refresh-token", { dryRun: false, check: true }), null);
  assert.equal(refusal("import", { dryRun: false, check: false }), null);
  assert.equal(refusal("series", { dryRun: false, check: false }), null);
});

test("zerno refuses a write command before reading the config", () => {
  const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), "zerno-"));
  const run = (args: string[]) =>
    spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", cli, ...args], {
      env: { ...process.env, PHOTO_POST_CONFIG: dir, PHOTO_POST_ROOT: dir },
      encoding: "utf8",
    });
  const publish = run(["publish", "019-x"]);
  assert.equal(publish.status, 1);
  assert.equal(publish.stdout, "");
  assert.equal(publish.stderr, `zerno: ${refusal("publish", { dryRun: false, check: false })}\n`);
  const schedule = run(["schedule", "019-x", "2026-12-12"]);
  assert.equal(schedule.status, 1);
  assert.equal(schedule.stdout, "");
  assert.equal(schedule.stderr, `zerno: ${refusal("schedule", { dryRun: false, check: false })}\n`);
  const help = run(["publish", "--help"]);
  assert.equal(help.status, 0);
  assert.ok(help.stdout.startsWith("zerno publish <post> [--dry-run]"), help.stdout);
});
