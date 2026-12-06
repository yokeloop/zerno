// One run of zerno series keeps its files in <post root>/_series/<YYYYMMDD-HHMM>/:
// run.json, decisions.json, the previews, the masters, the final frames and the
// contact sheets. listPostDirs of src/post.ts does not see the folder.

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Field, Own } from "./edit.ts";

export type RunState = "prepared" | "built" | "kept" | "undone";

export interface RunFrame {
  id: number;
  /** the RAF file name */
  source: string;
  captured: string;
  /** the post, from 1 */
  post: number;
  /** from frameName */
  name: string;
  own: Own;
  written: Field[];
  caption: string;
  snapshot: number | null;
  historyBefore: number | null;
  historyAfter: number | null;
}

export interface Run {
  state: RunState;
  created_at: string;
  catalog: string;
  filter: string[];
  series: string;
  slug: string;
  frames: RunFrame[];
  folders: string[];
  manifest: string | null;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function seriesDir(root: string): string {
  return join(root, "_series");
}

/** Makes the folder of a new run, named by the local time. */
export function newRunDir(root: string, now: Date): string {
  const name = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  const dir = join(seriesDir(root), name);
  if (existsSync(dir)) throw new Error(`the run folder ${dir} already exists: run the command again in a minute`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** The last run folder with a run.json by name, or null. */
export function latestRun(root: string): string | null {
  const base = seriesDir(root);
  if (!existsSync(base)) return null;
  const names = readdirSync(base)
    // a folder without run.json is a prepare that stopped: nothing to build, keep or undo
    .filter((n) => statSync(join(base, n)).isDirectory() && existsSync(join(base, n, "run.json")))
    .sort();
  return names.length ? join(base, names[names.length - 1]) : null;
}

/** The run folder given — a path or a name under _series/ — or the latest. */
export function resolveRun(root: string, ref?: string): string {
  if (ref) {
    const dir = ref.includes("/") ? ref : join(seriesDir(root), ref);
    if (!existsSync(join(dir, "run.json"))) throw new Error(`no run.json in ${dir}`);
    return dir;
  }
  const dir = latestRun(root);
  if (!dir) throw new Error(`no run found in ${seriesDir(root)}: run zerno series prepare first`);
  return dir;
}

export function readRun(dir: string): Run {
  const path = join(dir, "run.json");
  if (!existsSync(path)) throw new Error(`no ${path}`);
  return JSON.parse(readFileSync(path, "utf8")) as Run;
}

export function writeRun(dir: string, run: Run): void {
  const path = join(dir, "run.json");
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(run, null, 2) + "\n");
  renameSync(tmp, path);
}
