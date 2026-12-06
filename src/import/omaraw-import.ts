// Adding the new frames of one day folder to the catalog
// (docs/omaraw-calls.md, «import»).

import type { Omaraw } from "../omaraw.ts";

export function importDay(o: Omaraw, dir: string, _files: string[]): void {
  o.run(["import", dir, "--mode", "add", "--auto-tag"]);
}
