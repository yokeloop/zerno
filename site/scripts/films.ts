// The film tables of site/films.json brought into OmaRAW, once per laptop: each picture of
// RawTherapee's Film Simulation Collection (a Hald table) becomes a .cube of 32 points in
// OmaRAW's creative profiles, named "film <name>_sRGB". From then on `looks.ts` draws it on
// the page and `zerno site apply` lays it over the RAF, under the key "film:<name>".
//
//   curl -L -o HaldCLUT.zip https://rawtherapee.com/shared/HaldCLUT.zip && unzip HaldCLUT.zip
//   node --experimental-strip-types site/scripts/films.ts <the folder HaldCLUT>
//
// OmaRAW must be closed. A film already there is left as it is.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { catalogPath, openOmaraw } from "../../src/omaraw.ts";
import { sandbox } from "../../src/site/base.ts";
import { LOOKS_DIR, lookPaths } from "../../src/site/apply.ts";

const N = 32;
const src = process.argv[2] ?? join(homedir(), ".cache/zerno/films/rt/HaldCLUT");
const out = join(homedir(), ".cache/zerno/films/cube");
const { films } = JSON.parse(readFileSync(join(import.meta.dirname, "../films.json"), "utf8")) as { films: [string, string, string][] };

/** A Hald picture read at 32 points a side, red fastest: what a .cube lists. */
function table(file: string): string[] {
  const px = execFileSync("magick", [file, "-colorspace", "sRGB", "-type", "TrueColor", "-depth", "8", "rgb:-"], { maxBuffer: 1 << 28 });
  const n = Math.round(Math.cbrt(px.length / 3));
  if (n ** 3 * 3 !== px.length) throw new Error(`${file}: not a Hald table`);
  const at = (r: number, g: number, b: number, c: number) => px[(r + g * n + b * n * n) * 3 + c];
  const pos = Array.from({ length: N }, (_, i) => {
    const x = (i / (N - 1)) * (n - 1), lo = Math.min(Math.floor(x), n - 2);
    return [lo, x - lo] as const;
  });
  const rows: string[] = [];
  for (const [b, fb] of pos)
    for (const [g, fg] of pos)
      for (const [r, fr] of pos)
        rows.push([0, 1, 2].map((c) => {
          let v = 0;
          for (const [db, wb] of [[0, 1 - fb], [1, fb]]) for (const [dg, wg] of [[0, 1 - fg], [1, fg]]) for (const [dr, wr] of [[0, 1 - fr], [1, fr]]) v += wb * wg * wr * at(r + dr, g + dg, b + db, c);
          return (v / 255).toFixed(5);
        }).join(" "));
  return rows;
}

mkdirSync(out, { recursive: true });
const there = lookPaths(LOOKS_DIR);
const files: string[] = [];
for (const [, name, picture] of films) {
  if (there[`film:${name}`]) continue;
  const file = join(src, `${picture}.png`);
  if (!existsSync(file)) throw new Error(`no ${file}`);
  const cube = join(out, `film ${name}_sRGB.cube`);
  writeFileSync(cube, `# sRGB\n# ${picture}: RawTherapee Film Simulation Collection, CC BY-SA 4.0\nLUT_3D_SIZE ${N}\n${table(file).join("\n")}\n`);
  files.push(cube);
}
if (files.length) {
  // the profiles are OmaRAW's own, not a catalog's: the sandbox is catalog enough. The import
  // wants some frame open and changes nothing in it.
  const catalog = sandbox(catalogPath());
  const db = new DatabaseSync(`file:${catalog}?immutable=1`, { readOnly: true });
  const photo = (db.prepare("SELECT max(id) AS id FROM assets WHERE variant = 0").get() as { id: number }).id;
  db.close();
  const a = openOmaraw(catalog).apply({ photo, ops: files.map((f) => ({ op: "engine.importCreativeProfile", args: [f] })) });
  const bad = ((a.results as any[]) ?? []).filter((r) => r?.ok === false);
  if (bad.length) throw new Error(`OmaRAW refused ${bad.length}: ${bad[0].error}`);
}
const now = lookPaths(LOOKS_DIR);
const missing = films.filter(([, name]) => !now[`film:${name}`]);
console.log(`films: ${films.length}, brought in now: ${files.length}${missing.length ? `, missing: ${missing.map((f) => f[1]).join(", ")}` : ""}`);
