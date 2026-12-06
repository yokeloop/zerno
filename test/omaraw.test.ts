// The OmaRAW command line wrapper: the two refusals a command tells apart, the
// catalog named on every call, and the lines a command prints for them. A
// recording Spawn stands in for the omaraw process; no test starts OmaRAW.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  catalogPath,
  openOmaraw,
  OmarawDown,
  OmarawOpen,
  preflight,
  readAnswer,
  readParam,
  stopLine,
  type Spawn,
  type SpawnResult,
} from "../src/omaraw.ts";

const fixture = (name: string) => readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8");

function recording(answer: (cmd: string, args: string[]) => SpawnResult = () => ({ status: 0, stdout: '{"ok": true}', stderr: "" })) {
  const calls: { cmd: string; args: string[]; input?: string }[] = [];
  const spawn: Spawn = (cmd, args, input) => {
    calls.push({ cmd, args, input });
    return answer(cmd, args);
  };
  return { calls, spawn };
}

test("readAnswer: a loader error is OmarawDown", () => {
  const line = "omaraw: error while loading shared libraries: libopencv_core.so.413: cannot open shared object file";
  assert.throws(
    () => readAnswer({ status: 127, stdout: "", stderr: `${line}\n` }),
    (e: unknown) => e instanceof OmarawDown && e.message === line,
  );
});

test("readAnswer: a missing command is OmarawDown", () => {
  assert.throws(
    () => readAnswer({ status: null, stdout: "", stderr: "", error: new Error("spawnSync omaraw ENOENT") }),
    (e: unknown) => e instanceof OmarawDown && e.message.includes("spawnSync omaraw ENOENT"),
  );
});

test("readAnswer: an open window is OmarawOpen", () => {
  assert.throws(
    () => readAnswer({ status: 1, stdout: fixture("omaraw-open.json"), stderr: "" }),
    (e: unknown) => e instanceof OmarawOpen && e.message.includes("already open in another OmaRAW window"),
  );
});

test("readAnswer: another refusal keeps OmaRAW's own text", () => {
  const stdout = JSON.stringify({ ok: false, error: "develop is not a verb" });
  assert.throws(
    () => readAnswer({ status: 2, stdout, stderr: "" }),
    (e: unknown) => e instanceof Error && !(e instanceof OmarawDown) && !(e instanceof OmarawOpen) && e.message === "develop is not a verb",
  );
  assert.deepEqual(readAnswer({ status: 0, stdout: '{"ok": true, "count": 3}', stderr: "" }), { ok: true, count: 3 });
});

test("openOmaraw: every call names the catalog and --headless", () => {
  const r = recording();
  const o = openOmaraw("/photos/c.db", r.spawn);
  o.run(["list", "--rating", "3"]);
  o.apply({ photo: 12, ops: [] });
  o.inspect(12, true);
  const head = ["--headless", "--catalog", "/photos/c.db"];
  assert.deepEqual(r.calls[0], { cmd: "omaraw", args: [...head, "list", "--rating", "3"], input: undefined });
  assert.deepEqual(r.calls[1], { cmd: "omaraw", args: [...head, "apply", "-"], input: JSON.stringify({ photo: 12, ops: [] }) });
  assert.deepEqual(r.calls[2], { cmd: "omaraw", args: [...head, "inspect", "--photo", "12", "--full"], input: undefined });
  assert.equal(o.catalog, "/photos/c.db");
});

test("catalogPath reads ZERNO_CATALOG", () => {
  const saved = process.env.ZERNO_CATALOG;
  try {
    process.env.ZERNO_CATALOG = "/photos/other.db";
    assert.equal(catalogPath(), "/photos/other.db");
    delete process.env.ZERNO_CATALOG;
    assert.ok(catalogPath().endsWith("/.local/share/omaraw/catalog.db"), catalogPath());
  } finally {
    if (saved === undefined) delete process.env.ZERNO_CATALOG;
    else process.env.ZERNO_CATALOG = saved;
  }
});

test("preflight: omaraw that does not start, then an open window", () => {
  const spawnWith = (starts: boolean, running: boolean): Spawn => (cmd) => {
    if (cmd === "pgrep") return { status: running ? 0 : 1, stdout: running ? "4242\n" : "", stderr: "" };
    return starts
      ? { status: 0, stdout: '{"ok": true, "skill": "/usr/share/omaraw/skills/omaraw/SKILL.md"}', stderr: "" }
      : { status: 127, stdout: "", stderr: "omaraw: error while loading shared libraries: libopencv_core.so.413\n" };
  };
  assert.throws(() => preflight(openOmaraw("/photos/c.db", spawnWith(false, true))), (e: unknown) => e instanceof OmarawDown && e.message.includes("libopencv_core"));
  assert.throws(() => preflight(openOmaraw("/photos/c.db", spawnWith(true, true))), OmarawOpen);
  assert.doesNotThrow(() => preflight(openOmaraw("/photos/c.db", spawnWith(true, false))));
});

test('stopLine: the two lines, with and without "nothing was changed"', () => {
  const open = new OmarawOpen("x");
  const down = new OmarawDown("spawnSync omaraw ENOENT");
  assert.equal(stopLine(open, false), "OmaRAW is open — close OmaRAW and run the command again; nothing was changed");
  assert.equal(stopLine(open, true), "OmaRAW is open — close OmaRAW and run the command again");
  assert.equal(
    stopLine(down, false),
    "omaraw does not start (spawnSync omaraw ENOENT); reinstall the omaraw package and run the command again — nothing was changed",
  );
  assert.equal(stopLine(down, true), "omaraw does not start (spawnSync omaraw ENOENT); reinstall the omaraw package and run the command again");
  assert.equal(stopLine(new Error("other"), false), null);
});

test("readParam reads the four controls", () => {
  const answer = JSON.parse(fixture("omaraw-inspect.json"));
  const near = (got: number | undefined, want: number) => assert.ok(got !== undefined && Math.abs(got - want) < 1e-6, `${got} vs ${want}`);
  near(readParam(answer, "exposure", "compensate_exposure_bias"), 0);
  near(readParam(answer, "exposure", "exposure"), 0.7);
  near(readParam(answer, "sigmoid", "middle_grey_contrast"), 1.8);
  near(readParam(answer, "colorbalancergb", "chroma_global"), -0.22);
  assert.equal(readParam(answer, "exposure", "black"), undefined);
});
