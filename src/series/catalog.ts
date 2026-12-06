// The catalog as zerno series sees it: three calls over src/omaraw.ts. The only
// file of src/series/ that imports the wrapper; a test passes a Catalog of its own.

import { existsSync } from "node:fs";
import type { Omaraw, Op } from "../omaraw.ts";

export interface CatalogRow {
  id: number;
  filename: string;
  path: string;
  capturedIso: string;
}

export interface Catalog {
  /** the catalog file */
  path: string;
  list(filter: string[]): CatalogRow[];
  /** inspect --photo <id> --full */
  inspect(id: number): any;
  apply(id: number, ops: Op[]): { historyEnd: number | null; results: { result?: unknown }[] };
}

export function openCatalog(o: Omaraw): Catalog {
  if (!existsSync(o.catalog)) throw new Error(`catalog not found: ${o.catalog}`);
  return {
    path: o.catalog,
    list: (filter) => {
      const photos = o.run(["list", ...filter]).photos;
      return (Array.isArray(photos) ? photos : []).map((p: any) => ({
        id: Number(p.id),
        filename: String(p.filename),
        path: String(p.path),
        capturedIso: String(p.capturedIso ?? ""),
      }));
    },
    inspect: (id) => o.inspect(id, true),
    apply: (id, ops) => {
      const a = o.apply({ photo: id, ops });
      return {
        historyEnd: typeof a.historyEnd === "number" ? a.historyEnd : null,
        results: Array.isArray(a.results) ? (a.results as { result?: unknown }[]) : [],
      };
    },
  };
}
