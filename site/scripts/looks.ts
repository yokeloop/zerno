// The filters of the review site, made on einstein before a build: each of OmaRAW's
// film tables (.cube, sRGB) becomes a PNG the page draws with (N slices of N×N side by
// side, red across, green down, blue by slice), and OmaRAW's own looks and presets are
// listed as filters only the agent's render shows. Writes site/public/looks/.
//
//   node --experimental-strip-types site/scripts/looks.ts

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { deflateSync } from "node:zlib";
import { lookKey } from "../../src/site/edit.ts";

const PROFILES = process.env.ZERNO_LOOKS_DIR ?? join(homedir(), ".local/share/omaraw/omaraw/creative-profiles");
const CATALOG = process.env.ZERNO_CATALOG ?? join(homedir(), ".local/share/omaraw/catalog.db");
const OUT = join(import.meta.dirname, "../public/looks");

const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
const crc32 = (b: Buffer) => {
  let c = -1;
  for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
function png(w: number, h: number, rgb: Uint8Array): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.alloc(h * (w * 3 + 1));
  for (let y = 0; y < h; y++) Buffer.from(rgb.buffer, y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

function cube(text: string): { n: number; data: number[] } {
  let n = 0;
  const data: number[] = [];
  for (const line of text.split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const m = t.match(/^LUT_3D_SIZE\s+(\d+)/);
    if (m) n = Number(m[1]);
    else if (/^[-\d.]/.test(t)) data.push(...t.split(/\s+/).slice(0, 3).map(Number));
  }
  if (!n || data.length !== n ** 3 * 3) throw new Error("not a 3D cube");
  return { n, data };
}

const title = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());
// files are replaced in place, not the folder: a running `pnpm site:dev` keeps serving it
mkdirSync(OUT, { recursive: true });
for (const f of readdirSync(OUT)) rmSync(join(OUT, f), { force: true });
const index: { key: string; name: string; group: string; file?: string; size?: number; note?: string }[] = [];
// the films of site/films.json, in its groups and order (site/scripts/films.ts brings them into OmaRAW)
const films = (JSON.parse(readFileSync(join(import.meta.dirname, "../films.json"), "utf8")) as { films: [string, string, string][] }).films;
const order = new Map(films.map(([, name], i) => [`film:${name}`, i]));
if (existsSync(PROFILES))
  for (const f of readdirSync(PROFILES).sort()) {
    const m = f.match(/^(.+?)_sRGB--[0-9a-f]+\.cube$/);
    if (!m) continue;
    const { n, data } = cube(readFileSync(join(PROFILES, f), "utf8"));
    const w = n * n, rgb = new Uint8Array(w * n * 3);
    // cube order: red fastest, then green, then blue
    for (let b = 0; b < n; b++)
      for (let g = 0; g < n; g++)
        for (let r = 0; r < n; r++) {
          const i = (r + g * n + b * n * n) * 3, o = (g * w + b * n + r) * 3;
          for (let c = 0; c < 3; c++) rgb[o + c] = Math.round(Math.min(1, Math.max(0, data[i + c])) * 255);
        }
    const key = lookKey(m[1]), film = films[order.get(key) ?? -1];
    if (key.startsWith("film:") && !film) continue; // taken off the list; OmaRAW keeps it for the edits that use it
    const file = `${m[1].replace(/[^\w-]+/g, "-")}.png`;
    writeFileSync(join(OUT, file), png(w, n, rgb));
    index.push({ key, name: film?.[1] ?? title(m[1]), group: film?.[0] ?? "Fujifilm", file, size: n });
  }
index.sort((a, b) => (order.get(a.key) ?? -1) - (order.get(b.key) ?? -1));
const BUILTIN = ["Warm Portrait", "Clear Landscape", "Soft Colour", "Cinema Dusk", "Silver Monochrome", "Warm Monochrome"];
BUILTIN.forEach((name, i) => index.push({ key: `builtin:${i + 1}`, name, group: "OmaRAW", note: "only the render from the RAF shows it" }));
if (existsSync(CATALOG)) {
  const db = new DatabaseSync(`file:${CATALOG}?immutable=1`, { readOnly: true });
  const names = (db.prepare("SELECT name FROM presets ORDER BY id").all() as { name: string }[]).map((r) => r.name);
  db.close();
  // the photographer's own presets; trial names are left out
  for (const name of names.filter((x) => !/^(base|base-?\d|asd|dsa|contrast)$/i.test(x)))
    index.push({ key: `preset:${name}`, name: name.replace(/^Спектр · /, ""), group: name.startsWith("Спектр") ? "Спектр" : "Mine", note: "only the render from the RAF shows it" });
}
writeFileSync(join(OUT, "index.json"), JSON.stringify(index, null, 1) + "\n");
console.log(`looks: ${index.length}, film tables drawn on the page: ${index.filter((l: any) => l.file).length}`);
