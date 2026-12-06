// zerno series from the command line: the usage, and the stop on a missing
// catalog before omaraw is asked anything.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const run = (args: string[], env: Record<string, string> = {}) =>
  spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", cli, ...args], {
    env: { ...process.env, ...env },
    encoding: "utf8",
  });

test("zerno series --help prints the usage", () => {
  const r = run(["series", "--help"]);
  assert.equal(r.status, 0);
  assert.ok(r.stdout.startsWith("zerno series <prepare|build|keep|undo>"), r.stdout);
});

test("zerno series stops on a missing catalog", () => {
  const root = mkdtempSync(join(tmpdir(), "zerno-"));
  const catalog = join(root, "missing", "catalog.db");
  const r = run(["series", "prepare"], { ZERNO_CATALOG: catalog, PHOTO_POST_ROOT: root });
  assert.equal(r.status, 1);
  assert.equal(r.stderr, `zerno: catalog not found: ${catalog}\n`);
  assert.deepEqual(readdirSync(root), []);
});
