// The frames a series is made of. With --rating N: the catalog's frames with N
// stars or more. Without it: the catalog's picks together with the picks on the
// review site; a decision made on the site wins over the catalog's flag, so a
// frame picked in OmaRAW and rejected or cleared on the site is out.

import type { CatalogRow } from "./catalog.ts";
import type { SeriesDeps } from "./deps.ts";

export interface SitePicks {
  /** frame ids the photographer picked on the site */
  picked: number[];
  /** frame ids the photographer decided on the site without a pick (rejected or cleared) */
  unpicked: number[];
  /** catalog rows of the given ids, in any order; ids the catalog lacks are left out */
  rows: (ids: number[]) => CatalogRow[];
}

export function listPicks(deps: SeriesDeps, filter: string[]): CatalogRow[] {
  const rows = deps.catalog.list(filter);
  if (!deps.site || filter[0] !== "--flag") return rows;
  const out = new Set(deps.site.unpicked);
  const kept = rows.filter((r) => !out.has(r.id));
  const have = new Set(kept.map((r) => r.id));
  const extra = deps.site.rows(deps.site.picked.filter((id) => !have.has(id)));
  return [...kept, ...extra];
}
