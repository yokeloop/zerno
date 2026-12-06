// Reads of the OmaRAW catalog, by the sqlite3 command and read only: zerno has
// no runtime dependency. The one write is the backup, a `.backup` copy into
// another file; the catalog itself changes only through omaraw.

import { spawnSync } from "node:child_process";
import { mkdirSync, statSync } from "node:fs";
import { dirname } from "node:path";

/** A text value for SQL: every `'` doubled. */
export const q = (s: string): string => `'${s.replaceAll("'", "''")}'`;

const list = (values: (string | number)[]): string => values.map((v) => (typeof v === "number" ? String(v) : q(v))).join(", ");

function sqlite3(args: string[]): string {
  const r = spawnSync("sqlite3", args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (r.error) {
    if ((r.error as NodeJS.ErrnoException).code === "ENOENT") throw new Error("sqlite3 is not on PATH");
    throw r.error;
  }
  if (r.status !== 0) throw new Error(`sqlite3: ${r.stderr.trim() || `exit ${r.status}`}`);
  return r.stdout;
}

function query<T>(catalog: string, sql: string): T[] {
  const out = sqlite3(["-readonly", "-json", catalog, sql]).trim();
  return out ? (JSON.parse(out) as T[]) : [];
}

export interface AssetRow {
  id: number;
  path: string;
  edit_rev: number;
  model: string | null;
}

export function rowsByPath(catalog: string, paths: string[]): AssetRow[] {
  if (!paths.length) return [];
  return query<AssetRow>(catalog, `select id, path, edit_rev, model from assets where variant = 0 and path in (${list(paths)}) order by id`);
}

export function twin(catalog: string, name: string, size: number, day: string, notPath: string): string | null {
  const rows = query<{ path: string }>(
    catalog,
    `select path from assets where filename = ${q(name)} and size = ${size} and substr(captured_at, 1, 10) = ${q(day)} and path <> ${q(notPath)} order by id limit 1`,
  );
  return rows[0]?.path ?? null;
}

export interface MissingFolder {
  id: number;
  path: string;
  files: { filename: string; size: number }[];
}

export function missingFolders(catalog: string, destRoot: string, isDir: (path: string) => boolean): MissingFolder[] {
  const prefix = `${destRoot}/`;
  const folders = query<{ id: number; path: string }>(
    catalog,
    `select id, path from folders where substr(path, 1, ${prefix.length}) = ${q(prefix)} and exists (select 1 from assets where assets.folder_id = folders.id) order by path`,
  ).filter((f) => !isDir(f.path));
  if (!folders.length) return [];
  const files = query<{ folder_id: number; filename: string; size: number }>(
    catalog,
    `select folder_id, filename, size from assets where variant = 0 and folder_id in (${list(folders.map((f) => f.id))}) order by filename`,
  );
  return folders.map((f) => ({
    ...f,
    files: files.filter((x) => x.folder_id === f.id).map(({ filename, size }) => ({ filename, size })),
  }));
}

export function findAlbum(catalog: string, name: string, parentId: number | null): number | null {
  const rows = query<{ id: number }>(
    catalog,
    `select id from albums where name = ${q(name)} and coalesce(parent_id, 0) = ${parentId ?? 0} and coalesce(smart_rule, '') = '' and coalesce(smart_json, '') = '' order by id limit 1`,
  );
  return rows[0]?.id ?? null;
}

export function inAlbum(catalog: string, albumId: number, ids: number[]): Set<number> {
  if (!ids.length) return new Set();
  const rows = query<{ asset_id: number }>(catalog, `select asset_id from album_assets where album_id = ${albumId} and asset_id in (${list(ids)})`);
  return new Set(rows.map((r) => r.asset_id));
}

export function withKeyword(catalog: string, keyword: string, ids: number[]): Set<number> {
  if (!ids.length) return new Set();
  const rows = query<{ asset_id: number }>(
    catalog,
    `select ak.asset_id from asset_keywords ak join keywords k on k.id = ak.keyword_id where k.name = ${q(keyword)} and ak.asset_id in (${list(ids)})`,
  );
  return new Set(rows.map((r) => r.asset_id));
}

/** Copies the catalog into `dest` by `.backup`; returns the size of the copy. */
export function backup(catalog: string, dest: string): number {
  mkdirSync(dirname(dest), { recursive: true });
  // A dot-command argument in double quotes takes C escapes; in single quotes it cannot hold a `'`.
  sqlite3([catalog, `.backup "${dest.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`]);
  return statSync(dest).size;
}
