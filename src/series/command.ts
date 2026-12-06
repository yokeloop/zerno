// zerno series <prepare|build|keep|undo> [<run>] over the given SeriesDeps.

import { build } from "./build.ts";
import type { SeriesDeps } from "./deps.ts";
import { keep } from "./keep.ts";
import { prepare } from "./prepare.ts";
import { resolveRun } from "./run.ts";
import { undo } from "./undo.ts";

export async function runSeries(sub: string | undefined, ref: string | undefined, opts: { rating?: string }, deps: SeriesDeps): Promise<boolean> {
  if (opts.rating !== undefined && !/^[1-5]$/.test(opts.rating)) throw new Error("--rating needs 1 to 5");
  switch (sub) {
    case "prepare":
      return prepare(deps, { rating: opts.rating === undefined ? undefined : Number(opts.rating) });
    case "build":
      return build(deps, resolveRun(deps.root, ref));
    case "keep":
      return keep(deps, resolveRun(deps.root, ref));
    case "undo":
      return undo(deps, resolveRun(deps.root, ref));
    default:
      throw new Error("series needs prepare, build, keep or undo");
  }
}
