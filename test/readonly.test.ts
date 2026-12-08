// The switch: new, preview, publish and tick without --dry-run and refresh-token
// without --check refuse, the queue commands, the read commands and the dry runs
// pass, and the CLI refuses before it reads a config file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { OFF, refusal } from "../src/readonly.ts";

test("refusal: every write command refuses", () => {
  for (const cmd of ["new", "preview"]) {
    for (const flag of [false, true]) {
      const r = refusal(cmd, { dryRun: flag, check: flag });
      assert.ok(r?.endsWith(OFF), `${cmd} ${flag}: ${r}`);
    }
  }
  assert.ok(refusal("publish", { dryRun: false, check: false })?.endsWith(OFF));
  assert.ok(refusal("tick", { dryRun: false, check: false })?.endsWith(OFF));
  assert.ok(refusal("refresh-token", { dryRun: false, check: false })?.endsWith(OFF));
  assert.equal(refusal("publish", { dryRun: false, check: false }), `publish without --dry-run is off — ${OFF}`);
});

test("refusal: read commands and dry runs pass", () => {
  for (const cmd of ["check", "queue", "status"]) assert.equal(refusal(cmd, { dryRun: false, check: false }), null);
  assert.equal(refusal("publish", { dryRun: true, check: false }), null);
  assert.equal(refusal("tick", { dryRun: true, check: false }), null);
  assert.equal(refusal("refresh-token", { dryRun: false, check: true }), null);
  assert.equal(refusal("import", { dryRun: false, check: false }), null);
  assert.equal(refusal("series", { dryRun: false, check: false }), null);
  for (const cmd of ["upload", "approve", "schedule", "unschedule", "pull"]) {
    for (const flag of [false, true]) assert.equal(refusal(cmd, { dryRun: flag, check: flag }), null, `${cmd} ${flag}`);
  }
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
  const created = run(["new", "x"]);
  assert.equal(created.status, 1);
  assert.equal(created.stdout, "");
  assert.equal(created.stderr, `zerno: ${refusal("new", { dryRun: false, check: false })}\n`);
  const top = run(["--help"]);
  assert.equal(top.status, 0);
  assert.ok(/^Off: new, preview, publish and tick without --dry-run/m.test(top.stdout), top.stdout);
  assert.doesNotMatch(top.stdout, /Read-only/);
  assert.doesNotMatch(top.stdout, /^Off:.*(upload|approve|schedule|pull)/m);
  const help = run(["publish", "--help"]);
  assert.equal(help.status, 0);
  assert.ok(help.stdout.startsWith("zerno publish <post> [--dry-run]"), help.stdout);
});
