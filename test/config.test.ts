// KEY=VALUE parsing, the in-place update of ig.env, the atomic rewrite with
// mode 600, and the token never surviving into an error message.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEnv, updateEnvText, writeEnvAtomic } from "../src/config.ts";
import { daysLeft } from "../src/cli.ts";
import { redact } from "../src/redact.ts";

test("parseEnv: comments, export, quotes", () => {
  assert.deepEqual(parseEnv("# c\nA=1\nexport B='two words'\n\nC=\"x=y\"\nbad line\n"), { A: "1", B: "two words", C: "x=y" });
});

test("updateEnvText: replaces in place, appends new keys, keeps the rest", () => {
  const out = updateEnvText("IG_USER_ID=42\nIG_TOKEN=old-made-up\n# note\nIG_API=https://graph.example/v1\n", {
    IG_TOKEN: "new-made-up",
    IG_TOKEN_EXPIRES_AT: "2026-12-18T00:00:00Z",
  });
  assert.equal(out, "IG_USER_ID=42\nIG_TOKEN=new-made-up\n# note\nIG_API=https://graph.example/v1\nIG_TOKEN_EXPIRES_AT=2026-12-18T00:00:00Z\n");
});

test("writeEnvAtomic: content replaced, mode 600", () => {
  const f = join(mkdtempSync(join(tmpdir(), "photo-post-")), "ig.env");
  writeFileSync(f, "A=1\n", { mode: 0o644 });
  writeEnvAtomic(f, "A=2\n");
  assert.equal(readFileSync(f, "utf8"), "A=2\n");
  assert.equal(statSync(f).mode & 0o777, 0o600);
});

test("redact: access_token parameters and listed secrets are cut out", () => {
  const msg = "GET https://graph.example/me?access_token=FAKE123&fields=id failed for FAKEKEY";
  const out = redact(msg, ["FAKEKEY"]);
  assert.ok(!out.includes("FAKE123") && !out.includes("FAKEKEY"));
});

test("daysLeft: whole days to the expiry", () => {
  assert.equal(daysLeft("2026-12-18T00:00:00Z", new Date("2026-10-19T12:00:00Z")), 59);
});
