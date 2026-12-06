// raw-sync's output and the import call of OmaRAW.
import { test } from "node:test";
import assert from "node:assert/strict";
import { importDay } from "../src/import/omaraw-import.ts";
import { parseRawSync } from "../src/import/rawsync.ts";
import { openOmaraw, type Spawn } from "../src/omaraw.ts";

const HEADER = `Source:      /photos/card/DCIM
Destination: /photos/raw/<YYYY-MM-DD>/
Formats:     RAF
Date source: EXIF (exiftool)

`;

test("parseRawSync: copied lines and the summary", () => {
  const r = parseRawSync(`${HEADER}copied:    DSCF0001.RAF -> 2026-12-03/
copied:    DSCF0002.RAF -> 2026-12-04/

Done. scanned=3  copied=2  duplicates=1  collisions=0  size=60MB
`);
  assert.deepEqual(r, {
    copied: [
      { name: "DSCF0001.RAF", day: "2026-12-03" },
      { name: "DSCF0002.RAF", day: "2026-12-04" },
    ],
    scanned: 3,
    duplicates: 1,
    collisions: 0,
  });
});

test("parseRawSync: nothing new", () => {
  const r = parseRawSync(`${HEADER}\nDone. scanned=146  copied=0  duplicates=146  collisions=0  size=0B\n`);
  assert.deepEqual(r.copied, []);
  assert.equal(r.duplicates, 146);
  assert.equal(r.scanned, 146);
});

test("parseRawSync: no summary line throws", () => {
  assert.throws(() => parseRawSync(`${HEADER}copied:    DSCF0001.RAF -> 2026-12-03/\n`), /raw-sync gave no summary line/);
});

test("importDay passes the catalog, the folder and --auto-tag", () => {
  const calls: string[][] = [];
  const spawn: Spawn = (_cmd, args) => {
    calls.push(args);
    return { status: 0, stdout: '{"ok": true, "imported": 2}', stderr: "" };
  };
  importDay(openOmaraw("/photos/c.db", spawn), "/photos/raw/2026-12-03", ["/photos/raw/2026-12-03/DSCF0001.RAF", "/photos/raw/2026-12-03/DSCF0002.RAF"]);
  assert.deepEqual(calls, [["--headless", "--catalog", "/photos/c.db", "import", "/photos/raw/2026-12-03", "--mode", "add", "--auto-tag"]]);
});
