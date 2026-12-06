// zerno series keep, after the photographer's yes: one draft folder per post with
// its final frames, caption.txt and post.json, and series-<first>-<last>.json with
// one publishing date per post. Nothing is uploaded, approved or scheduled.

import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addEvent, emptyPost, folderFrames, nextNumber, writePost } from "../post.ts";
import { PUBLISH_TIME, TZ, formatLocal, zonedToUtc } from "../schedule.ts";
import { postCaption } from "./captions.ts";
import { planDates } from "./dates.ts";
import type { SeriesDeps } from "./deps.ts";
import { isoNow } from "./prepare.ts";
import { readRun, writeRun } from "./run.ts";

export async function keep(deps: SeriesDeps, dir: string): Promise<boolean> {
  const run = readRun(dir);
  if (run.state !== "built") throw new Error(`nothing to keep: this run is ${run.state}`);
  const posts = [...new Set(run.frames.map((f) => f.post))].sort((a, b) => a - b);
  const now = deps.now();
  const dates = planDates(await deps.taken(), formatLocal(now.toISOString()).slice(0, 10), posts.length);
  let ok = true;
  const folders: string[] = [];
  const entries: unknown[] = [];
  posts.forEach((p, i) => {
    const frames = run.frames.filter((f) => f.post === p);
    const number = nextNumber(deps.root);
    const slug = `${run.slug}-${String(i + 1).padStart(2, "0")}`;
    const name = `${number}-${slug}`;
    const postDir = join(deps.root, name);
    mkdirSync(postDir, { recursive: true });
    for (const f of frames) copyFileSync(join(dir, "final", String(p), f.name), join(postDir, f.name));
    const caption = postCaption(frames.map((f) => f.caption));
    writeFileSync(join(postDir, "caption.txt"), `${caption}\n`);
    const post = emptyPost(number, slug, run.series);
    post.frames = folderFrames(postDir).frames;
    addEvent(post, "created", { by: "series" });
    writePost(postDir, post);
    const report = deps.check(postDir, post, caption);
    for (const e of report.errors) {
      deps.out(`  ERROR: ${name}: ${e}`);
      ok = false;
    }
    folders.push(name);
    entries.push({
      dir: name,
      publish_date: dates[i],
      publish_at: zonedToUtc(dates[i], PUBLISH_TIME),
      frames: frames.map((f) => ({ file: f.name, photo: f.id, source: f.source, captured: f.captured, caption: f.caption, written: f.written })),
    });
    deps.out(`${name}  ${frames.length} frames  ${dates[i]} ${PUBLISH_TIME} ${TZ}`);
  });
  const manifest = join(deps.root, `series-${folders[0].slice(0, 3)}-${folders[folders.length - 1].slice(0, 3)}.json`);
  writeFileSync(manifest, JSON.stringify({ series: run.series, slug: run.slug, created_at: isoNow(now), posts: entries }, null, 2) + "\n");
  run.state = "kept";
  run.folders = folders;
  run.manifest = manifest;
  writeRun(dir, run);
  deps.out(`manifest: ${manifest}`);
  return ok;
}
