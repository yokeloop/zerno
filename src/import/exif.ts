// The recipe tags of the RAF files, read by exiftool.

import { spawnSync } from "node:child_process";
import { EXIF_TAGS, type Tags } from "./recipes.ts";

const BATCH = 200;

export function readTags(files: string[]): Map<string, Tags> {
  const out = new Map<string, Tags>();
  for (let i = 0; i < files.length; i += BATCH) {
    const batch = files.slice(i, i + BATCH);
    const r = spawnSync("exiftool", ["-j", "-m", ...EXIF_TAGS.map((t) => `-${t}`), ...batch], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
    if (r.error) {
      if ((r.error as NodeJS.ErrnoException).code === "ENOENT") throw new Error("exiftool is not on PATH");
      throw r.error;
    }
    if (!r.stdout.trim()) throw new Error(`exiftool read nothing: ${r.stderr.split("\n").find((l) => l.trim() !== "") ?? `exit ${r.status}`}`);
    for (const row of JSON.parse(r.stdout) as Record<string, unknown>[]) {
      const tags: Tags = {};
      for (const [k, v] of Object.entries(row)) if (k !== "SourceFile") tags[k] = String(v);
      out.set(String(row.SourceFile), tags);
    }
  }
  return out;
}
