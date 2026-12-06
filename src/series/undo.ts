// zerno series undo, after the photographer's no: every frame the build changed
// jumps back to its history position before the build. A frame edited since is
// left as it is. The snapshots stay in the catalog.

import { basename } from "node:path";
import { snapshotName } from "./build.ts";
import type { SeriesDeps } from "./deps.ts";
import { readRun, writeRun } from "./run.ts";

export function undo(deps: SeriesDeps, dir: string): boolean {
  const run = readRun(dir);
  if (run.state === "kept") throw new Error(`this run is kept: its folders exist (${run.folders.join(", ")})`);
  const touched = run.frames.filter((f) => f.snapshot !== null);
  if (run.state === "undone") {
    deps.out("this run is already undone: nothing to return");
    return true;
  }
  if (run.state === "prepared" && touched.length === 0) {
    deps.out("nothing was written to the catalog");
    return true;
  }
  let ok = true;
  let returned = 0;
  for (const f of touched) {
    if (f.historyAfter === null || f.historyBefore === null) {
      deps.out(`${f.source}: not returned, the build stopped on this frame; the snapshot "${snapshotName(dir)}" holds its state`);
      ok = false;
      continue;
    }
    const at = deps.catalog.inspect(f.id)?.develop?.historyEnd;
    if (at !== f.historyAfter) {
      deps.out(`${f.source}: edited after the build, left as it is`);
      ok = false;
      continue;
    }
    deps.catalog.apply(f.id, [{ op: "engine.jumpHistory", args: [f.historyBefore] }]);
    const back = deps.catalog.inspect(f.id)?.develop?.historyEnd;
    if (back !== f.historyBefore) {
      deps.out(`${f.source}: not returned, OmaRAW is at history position ${back}, not ${f.historyBefore}`);
      ok = false;
      continue;
    }
    returned++;
  }
  run.state = "undone";
  writeRun(dir, run);
  deps.out(`undo: ${returned} of ${touched.length} frames returned (${basename(dir)})`);
  return ok;
}
