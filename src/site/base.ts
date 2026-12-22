// The base copies of the review site: OmaRAW's own render of each frame's start (its
// edit before the site touched it), the whole frame without the site's geometry, 1600 px
// and 400 px. The page develops the photographer's edit over this base in WebGL, so the
// preview starts from the colour and tone the RAF really has, not from the camera JPEG.
//
// OmaRAW renders in a sandbox: a copy of the catalog in ~/.cache/zerno/sandbox (a
// reflink on btrfs, so it costs no space), never the real catalog. The copy is made
// again when the real one is newer. A base is made again when the frame's start
// changes (site-starts.json) or, for a frame the site never edited, its edit_rev.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { openOmaraw, type Omaraw, type Op } from "../omaraw.ts";
import { basePlan, baseOf, readStart, type Start } from "./apply.ts";
import type { Base } from "./edit.ts";

export interface BaseCopy {
  key: string;
  w: number;
  h: number;
  v: string;
  start: Base;
  shot: string | null;
}

export const sandboxDir = (env: NodeJS.ProcessEnv = process.env): string => env.ZERNO_SANDBOX || join(homedir(), ".cache/zerno/sandbox");

const FILES = ["catalog.db", "engine-library.db"];

/** A fresh copy of the catalog for OmaRAW to render in; OmaRAW must be closed, the real catalog may not change under the copy. */
export function sandbox(catalog: string, dir: string = sandboxDir()): string {
  mkdirSync(dir, { recursive: true });
  const src = join(catalog, "..");
  const stale = FILES.some((f) => !existsSync(join(dir, f)) || (existsSync(join(src, f)) && statSync(join(src, f)).mtimeMs > statSync(join(dir, f)).mtimeMs));
  if (stale) {
    for (const f of FILES) {
      if (!existsSync(join(src, f))) continue;
      rmSync(join(dir, `${f}.tmp`), { force: true });
      // a reflink where the file system has them, a plain copy elsewhere
      try {
        execFileSync("cp", ["--reflink=auto", join(src, f), join(dir, `${f}.tmp`)]);
      } catch {
        copyFileSync(join(src, f), join(dir, `${f}.tmp`));
      }
      renameSync(join(dir, `${f}.tmp`), join(dir, f));
      for (const side of ["-wal", "-shm", ".lock"]) rmSync(join(dir, f + side), { force: true });
    }
  }
  return join(dir, "catalog.db");
}

/** What makes a base out of date. */
export function baseKey(start: Start | undefined, editRev: number): string {
  // the start's equalizer, read later for the mixer, does not change the picture
  const { mixer, ...seen } = start ?? ({} as Start);
  return start ? `s:${createHash("sha1").update(JSON.stringify(seen)).digest("hex").slice(0, 12)}` : `r:${editRev}`;
}

/** One line on how the frame was shot, from the RAF: "ISO 500 · 23 mm · f/2 · 1/10000 s · Classic Negative". */
export function shotLine(t: Record<string, unknown>): string | null {
  const parts: string[] = [];
  if (t.ISO) parts.push(`ISO ${t.ISO}`);
  if (t.FocalLength) parts.push(`${String(t.FocalLength).replace(/\.0 mm$/, " mm")}`);
  if (t.FNumber) parts.push(`f/${t.FNumber}`);
  if (t.ExposureTime) parts.push(`${t.ExposureTime} s`);
  if (t.FilmMode) parts.push(String(t.FilmMode).replace(/^F\d\/|\s*\(.*\)$/g, ""));
  return parts.length ? parts.join(" · ") : null;
}

export interface BaseDeps {
  /** the real catalog: edit_rev of each frame and the place to copy from */
  catalog: string;
  dir: string;
  starts: Record<string, Start>;
  exiftool: string;
  magick: string;
  out: (line: string) => void;
  omaraw?: (catalog: string) => Omaraw;
  sandboxDir?: string;
}

const indexPath = (dir: string) => join(dir, "bases.json");

/** Make the base copies of the frames that lack an up-to-date one; returns every frame's base. */
export function makeBases(frames: { id: number; path: string }[], deps: BaseDeps): Map<number, BaseCopy> {
  mkdirSync(deps.dir, { recursive: true });
  const index: Record<string, BaseCopy> = existsSync(indexPath(deps.dir)) ? JSON.parse(readFileSync(indexPath(deps.dir), "utf8")) : {};
  const db = new DatabaseSync(`file:${deps.catalog}?immutable=1`, { readOnly: true });
  const rev = new Map<number, number>();
  try {
    const q = db.prepare("SELECT edit_rev FROM assets WHERE id = ?");
    for (const f of frames) rev.set(f.id, Number((q.get(f.id) as any)?.edit_rev ?? 0));
  } finally {
    db.close();
  }
  const keyOf = (id: number) => baseKey(deps.starts[String(id)], rev.get(id) ?? 0);
  const todo = frames.filter((f) => {
    const b = index[String(f.id)];
    return !b || b.key !== keyOf(f.id) || !existsSync(join(deps.dir, `${f.id}-m.jpg`)) || !existsSync(join(deps.dir, `${f.id}-s.jpg`));
  });
  if (todo.length) {
    const o = (deps.omaraw ?? openOmaraw)(sandbox(deps.catalog, deps.sandboxDir));
    deps.out(`  base copies from OmaRAW: ${todo.length} frames`);
    const work = join(deps.dir, "work");
    mkdirSync(work, { recursive: true });
    // one OmaRAW process per twenty frames: its start-up costs more than a render
    for (let i = 0; i < todo.length; i += 20) {
      const chunk = todo.slice(i, i + 20);
      const ops: Op[] = [];
      const at: { id: number; values: number; out: string }[] = [];
      for (const f of chunk) {
        const out = join(work, `${f.id}.jpg`);
        rmSync(out, { force: true });
        at.push({ id: f.id, values: ops.length, out });
        ops.push({ op: "engine.currentValues", args: [false], photo: f.id });
        for (const o of basePlan(deps.starts[String(f.id)], out, 1600)) ops.push({ ...o, photo: f.id });
      }
      const a = o.apply({ ops });
      const results: any[] = Array.isArray(a.results) ? a.results : [];
      for (const { id, values, out } of at) {
        const f = chunk.find((x) => x.id === id)!;
        const recorded = deps.starts[String(id)];
        const list = results[values]?.result;
        if (!existsSync(out) || !Array.isArray(list)) {
          deps.out(`  #${id}: OmaRAW did not render the base — left out of this push`);
          continue;
        }
        const read = readStart({ develop: { params: list } }, recorded?.at ?? "");
        const start = recorded ? { ...read, ...recorded } : read;
        for (const [size, edge, q] of [["m", 1600, 82], ["s", 400, 75]] as const) {
          const file = join(deps.dir, `${id}-${size}.jpg`);
          execFileSync(deps.magick, [out, "-resize", `${edge}x${edge}>`, "-strip", "-sampling-factor", "4:2:0", "-interlace", "Plane", "-quality", String(q), `${file}.tmp.jpg`]);
          renameSync(`${file}.tmp.jpg`, file);
        }
        rmSync(out, { force: true });
        const m = join(deps.dir, `${id}-m.jpg`);
        const [w, h] = execFileSync(deps.magick, ["identify", "-format", "%w %h", m], { encoding: "utf8" }).trim().split(" ").map(Number);
        let shot: string | null = null;
        try {
          const t = JSON.parse(execFileSync(deps.exiftool, ["-j", "-ISO", "-FocalLength", "-FNumber", "-ExposureTime", "-FilmMode", f.path], { encoding: "utf8" }))[0] ?? {};
          shot = shotLine(t);
        } catch {
          shot = null;
        }
        index[String(id)] = { key: keyOf(id), w, h, v: createHash("sha1").update(readFileSync(m)).digest("hex").slice(0, 10), start: baseOf(start), shot };
      }
      writeFileSync(`${indexPath(deps.dir)}.tmp`, JSON.stringify(index, null, 1) + "\n");
      renameSync(`${indexPath(deps.dir)}.tmp`, indexPath(deps.dir));
      deps.out(`  base copies: ${Math.min(i + 20, todo.length)} of ${todo.length}`);
    }
    const missing = frames.filter((f) => !index[String(f.id)]);
    if (missing.length) throw new Error(`no base copy for ${missing.map((f) => f.id).join(", ")}`);
  }
  return new Map(frames.map((f) => [f.id, index[String(f.id)]]));
}
