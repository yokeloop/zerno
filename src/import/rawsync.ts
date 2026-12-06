// raw-sync of dotfiles (~/.local/bin/raw-sync) copies the RAW files of a card
// into <dest>/<YYYY-MM-DD>/ and prints one `copied:` line per file and a
// `Done.` summary line; zerno reads those lines and nothing else.

import { spawnSync } from "node:child_process";

export interface RawSyncResult {
  copied: { name: string; day: string }[];
  scanned: number;
  duplicates: number;
  collisions: number;
}

const COPIED_RE = /^copied:\s+(.+?) -> (\d{4}-\d{2}-\d{2})\/$/;
const DONE_RE = /^Done\. scanned=(\d+)\s+copied=(\d+)\s+duplicates=(\d+)\s+collisions=(\d+)/;

export function parseRawSync(stdout: string): RawSyncResult {
  const copied: RawSyncResult["copied"] = [];
  let done: RegExpExecArray | null = null;
  for (const line of stdout.split("\n")) {
    const c = COPIED_RE.exec(line);
    if (c) copied.push({ name: c[1], day: c[2] });
    done = DONE_RE.exec(line) ?? done;
  }
  if (!done) throw new Error("raw-sync gave no summary line");
  return { copied, scanned: Number(done[1]), duplicates: Number(done[3]), collisions: Number(done[4]) };
}

export interface RawSyncRun extends RawSyncResult {
  /** raw-sync's own `WARN:` lines from its stderr. */
  warnings: string[];
}

export function runRawSync(card: string | undefined, destRoot: string): RawSyncRun {
  const r = spawnSync("raw-sync", card ? [card] : [], {
    env: { ...process.env, RAW_SYNC_DEST: destRoot, RAW_SYNC_EXT: "RAF" },
    encoding: "utf8",
  });
  if (r.error) {
    if ((r.error as NodeJS.ErrnoException).code === "ENOENT") throw new Error("raw-sync is not on PATH (it comes from dotfiles)");
    throw r.error;
  }
  if (r.status !== 0) throw new Error(r.stderr.split("\n").find((l) => l.trim() !== "") ?? `raw-sync exited ${r.status}`);
  return { ...parseRawSync(r.stdout), warnings: r.stderr.split("\n").filter((l) => l.startsWith("WARN:")) };
}
