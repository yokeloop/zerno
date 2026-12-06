// Adding the new frames of one day folder to the catalog. `omaraw import`
// takes a folder only, and a repeat import of a folder adds only the files
// without a row (docs/omaraw-calls.md, section 3); the caller checks the rows.

import type { Omaraw } from "../omaraw.ts";

export function importDay(o: Omaraw, dir: string, _files: string[]): void {
  o.run(["import", dir, "--mode", "add", "--auto-tag"]);
}
