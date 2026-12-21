// zerno series prepare: the picked frames in capture order, split into posts, a
// preview of each, and decisions.json for the agent to fill. The only op sent to
// the catalog is the preview's export.

import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { SeriesDeps } from "./deps.ts";
import { ownEdits, type Field, type Own } from "./edit.ts";
import { latestRun, newRunDir, readRun, writeRun, type Run, type RunFrame } from "./run.ts";
import { listPicks } from "./picks.ts";
import { PREVIEW } from "./settings.ts";
import { chunkFrames, frameName, orderFrames } from "./split.ts";

export interface Decision {
  rotation: number | null;
  crop: { x: number; y: number; size: number } | null;
  caption: string;
}

export interface Decisions {
  series: string;
  slug: string;
  frames: Record<string, Decision>;
}

const FIELDS: Field[] = ["crop", "horizon", "grain", "sharpen"];

export const ownList = (own: Own): Field[] => FIELDS.filter((f) => own[f]);

export const isoNow = (d: Date): string => d.toISOString().replace(/\.\d{3}Z$/, "Z");

export function prepare(deps: SeriesDeps, opts: { rating?: number }): boolean {
  const filter = opts.rating === undefined ? ["--flag", "pick"] : ["--rating", String(opts.rating)];
  const rows = listPicks(deps, filter);
  if (rows.length === 0) {
    deps.out(opts.rating === undefined ? "no frame picked: nothing to do" : `no frame with ${opts.rating} stars or more: nothing to do`);
    return true;
  }
  const last = latestRun(deps.root);
  if (last) {
    const prev = readRun(last);
    if (prev.state === "built" || (prev.state === "prepared" && prev.frames.some((f) => f.snapshot !== null)))
      throw new Error(`the run ${basename(last)} is built: zerno series keep or zerno series undo first`);
  }
  const posts = chunkFrames(orderFrames(rows));
  const dir = newRunDir(deps.root, deps.now());
  mkdirSync(join(dir, "preview"), { recursive: true });
  const frames: RunFrame[] = [];
  posts.forEach((post, p) =>
    post.forEach((row, i) => {
      const own = ownEdits(deps.catalog.inspect(row.id));
      const name = frameName(i + 1, row.filename);
      deps.catalog.apply(row.id, [{ op: "engine.exportJpeg", args: [join(dir, "preview", name), PREVIEW.edge, PREVIEW.quality] }]);
      frames.push({
        id: row.id,
        source: row.filename,
        captured: row.capturedIso,
        post: p + 1,
        name,
        own,
        written: [],
        caption: "",
        snapshot: null,
        historyBefore: null,
        historyAfter: null,
      });
    }),
  );
  const run: Run = {
    state: "prepared",
    created_at: isoNow(deps.now()),
    catalog: deps.catalog.path,
    filter,
    series: "",
    slug: "",
    frames,
    folders: [],
    manifest: null,
  };
  writeRun(dir, run);
  const decisions: Decisions = {
    series: "",
    slug: "",
    frames: Object.fromEntries(
      frames.map((f) => [
        String(f.id),
        {
          rotation: f.own.crop || f.own.horizon ? null : 0,
          crop: f.own.crop ? null : { x: 0.5, y: 0.5, size: 1 },
          caption: "",
        },
      ]),
    ),
  };
  const decisionsPath = join(dir, "decisions.json");
  writeFileSync(decisionsPath, JSON.stringify(decisions, null, 2) + "\n");
  for (const f of frames) {
    const kept = ownList(f.own);
    deps.out(`post ${f.post}  ${f.name}  ${f.source}  ${f.captured}${kept.length ? `  kept: ${kept.join(", ")}` : ""}`);
  }
  posts.forEach((post, p) => deps.out(`post ${p + 1}: ${post.length} frames`));
  deps.out(`run: ${dir}`);
  deps.out(`decisions: ${decisionsPath}`);
  return true;
}
