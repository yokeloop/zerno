// decisions.json of a run: the agent's horizon, crop and caption per frame, and
// the name and slug of the series. Every problem is named at once, before any write.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { captionProblems } from "./captions.ts";
import type { Decisions } from "./prepare.ts";
import type { Run } from "./run.ts";
import { LIMITS } from "./settings.ts";

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export function readDecisions(dir: string, run: Run): Decisions {
  const path = join(dir, "decisions.json");
  if (!existsSync(path)) throw new Error(`no ${path}: run zerno series prepare first`);
  let d: any;
  try {
    d = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    throw new Error(`${path}: not JSON: ${(e as Error).message}`);
  }
  const problems: string[] = [];
  if (typeof d?.series !== "string" || !d.series.trim()) problems.push("series is empty");
  if (typeof d?.slug !== "string" || !SLUG_RE.test(d.slug)) problems.push(`slug "${d?.slug ?? ""}": only a-z, 0-9 and hyphens`);
  const frames = d?.frames && typeof d.frames === "object" ? d.frames : {};
  for (const f of run.frames) {
    const e = frames[String(f.id)];
    if (!e || typeof e !== "object") {
      problems.push(`${f.source}: no entry in decisions.json`);
      continue;
    }
    if (e.rotation !== null && !(isNum(e.rotation) && Math.abs(e.rotation) <= LIMITS.rotation))
      problems.push(`${f.source}: rotation ${JSON.stringify(e.rotation)}, need a number from -${LIMITS.rotation} to ${LIMITS.rotation} or null`);
    if (e.crop !== null) {
      const c = e.crop;
      if (!c || typeof c !== "object") problems.push(`${f.source}: crop needs x, y and size, or null`);
      else {
        if (!isNum(c.x) || c.x < 0 || c.x > 1) problems.push(`${f.source}: crop.x ${JSON.stringify(c.x)}, need 0 to 1`);
        if (!isNum(c.y) || c.y < 0 || c.y > 1) problems.push(`${f.source}: crop.y ${JSON.stringify(c.y)}, need 0 to 1`);
        if (!isNum(c.size) || c.size < LIMITS.minCropSize || c.size > 1)
          problems.push(`${f.source}: crop.size ${JSON.stringify(c.size)}, need ${LIMITS.minCropSize} to 1`);
      }
    }
    if (typeof e.caption !== "string") problems.push(`${f.source}: caption is not a text`);
    else for (const p of captionProblems(e.caption)) problems.push(`${f.source}: caption ${p}`);
  }
  if (problems.length) throw new Error(`${path}:\n${problems.map((p) => `  ${p}`).join("\n")}`);
  return d as Decisions;
}
