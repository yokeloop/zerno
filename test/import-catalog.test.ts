// The catalog reads of import on a small catalog made by sqlite3: the six
// tables in the columns the functions read, and a few rows.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { backup, findAlbum, inAlbum, missingFolders, q, rowsByPath, twin, withKeyword } from "../src/import/catalog.ts";

const haveSqlite = spawnSync("sqlite3", ["-version"]).status === 0;
const skip = haveSqlite ? false : "sqlite3 is not on PATH";

const SCHEMA = `
create table folders (id integer primary key, path text not null unique, parent_id integer, name text not null);
create table assets (id integer primary key, folder_id integer not null, path text not null, filename text not null, size integer,
  captured_at text, model text, edit_rev integer not null default 0, variant integer not null default 0, unique(path, variant));
create table albums (id integer primary key, name text not null, parent_id integer, smart_rule text, smart_json text);
create table album_assets (album_id integer not null, asset_id integer not null, primary key (album_id, asset_id));
create table keywords (id integer primary key, name text not null unique collate nocase, parent_id integer);
create table asset_keywords (asset_id integer not null, keyword_id integer not null, primary key (asset_id, keyword_id));
insert into folders values (1, '/photos/raw/2026-12-03', null, '2026-12-03'), (2, '/photos/raw/2026-12-04', null, '2026-12-04'),
  (3, '/photos/elsewhere/2026-11-01', null, '2026-11-01'), (4, '/photos/raw/empty', null, 'empty'), (5, '/photos/raw/it''s', null, 'it''s');
insert into assets values
  (10, 1, '/photos/raw/2026-12-03/DSCF0001.RAF', 'DSCF0001.RAF', 100, '2026-12-03T18:35:00', 'X100VI', 0, 0),
  (11, 1, '/photos/raw/2026-12-03/DSCF0001.RAF', 'DSCF0001.RAF', 100, '2026-12-03T18:35:00', 'X100VI', 0, 1),
  (12, 1, '/photos/raw/2026-12-03/DSCF0002.RAF', 'DSCF0002.RAF', 200, '2026-12-03T18:36:00', 'X100VI', 3, 0),
  (20, 2, '/photos/raw/2026-12-04/DSCF0010.RAF', 'DSCF0010.RAF', 300, '2026-12-04T09:12:00', 'X100VI', 0, 0),
  (30, 3, '/photos/elsewhere/2026-11-01/DSCF0100.RAF', 'DSCF0100.RAF', 400, '2026-11-01T10:00:00', 'X100VI', 0, 0),
  (40, 5, '/photos/raw/it''s/DSCF0200.RAF', 'DSCF0200.RAF', 500, '2026-12-05T10:00:00', 'X100VI', 0, 0);
insert into albums values (1, '2026-12', 0, null, null), (2, '2026-12-03', 1, null, null), (3, '2026-12-03', null, '', ''),
  (4, 'Smart', 0, 'rating >= 3', null);
insert into album_assets values (2, 10), (2, 12);
insert into keywords values (1, 'import-2026-12-06', null);
insert into asset_keywords values (12, 1), (20, 1);
`;

function makeCatalog(): string {
  const dir = mkdtempSync(join(tmpdir(), "zerno-catalog-"));
  const file = join(dir, "catalog.db");
  const r = spawnSync("sqlite3", [file, SCHEMA], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return file;
}

test("rowsByPath finds the rows and skips variants", { skip }, () => {
  const c = makeCatalog();
  const rows = rowsByPath(c, ["/photos/raw/2026-12-03/DSCF0001.RAF", "/photos/raw/2026-12-03/DSCF0002.RAF", "/photos/raw/2026-12-03/none.RAF"]);
  assert.deepEqual(rows, [
    { id: 10, path: "/photos/raw/2026-12-03/DSCF0001.RAF", edit_rev: 0, model: "X100VI" },
    { id: 12, path: "/photos/raw/2026-12-03/DSCF0002.RAF", edit_rev: 3, model: "X100VI" },
  ]);
  assert.deepEqual(rowsByPath(c, []), []);
});

test("twin: same name, size and day under another path", { skip }, () => {
  const c = makeCatalog();
  const fresh = "/photos/raw/2026-12-04/fresh/DSCF0010.RAF";
  assert.equal(twin(c, "DSCF0010.RAF", 300, "2026-12-04", fresh), "/photos/raw/2026-12-04/DSCF0010.RAF");
  assert.equal(twin(c, "DSCF0010.RAF", 301, "2026-12-04", fresh), null);
  assert.equal(twin(c, "DSCF0010.RAF", 300, "2026-12-05", fresh), null);
  assert.equal(twin(c, "DSCF0010.RAF", 300, "2026-12-04", "/photos/raw/2026-12-04/DSCF0010.RAF"), null);
});

test("missingFolders: a folder whose path is gone, under the root only", { skip }, () => {
  const c = makeCatalog();
  const present = new Set(["/photos/raw/2026-12-03"]);
  const r = missingFolders(c, "/photos/raw", (p) => present.has(p));
  assert.deepEqual(
    r.map((f) => f.path),
    ["/photos/raw/2026-12-04", "/photos/raw/it's"],
  );
  assert.deepEqual(r[0], { id: 2, path: "/photos/raw/2026-12-04", files: [{ filename: "DSCF0010.RAF", size: 300 }] });
});

test("findAlbum tells a day album from a top-level album of the same name", { skip }, () => {
  const c = makeCatalog();
  assert.equal(findAlbum(c, "2026-12-03", 1), 2);
  assert.equal(findAlbum(c, "2026-12-03", 0), 3);
  assert.equal(findAlbum(c, "2026-12-03", null), 3);
  assert.equal(findAlbum(c, "2026-12", null), 1);
  assert.equal(findAlbum(c, "Smart", 0), null);
  assert.equal(findAlbum(c, "2026-12-04", 1), null);
});

test("inAlbum and withKeyword return the members", { skip }, () => {
  const c = makeCatalog();
  assert.deepEqual(inAlbum(c, 2, [10, 12, 20]), new Set([10, 12]));
  assert.deepEqual(withKeyword(c, "import-2026-12-06", [10, 12, 20]), new Set([12, 20]));
  assert.deepEqual(withKeyword(c, "import-2026-12-07", [10, 12, 20]), new Set());
});

test("backup writes a copy the same query reads", { skip }, () => {
  const c = makeCatalog();
  const dest = join(c, "..", "backups", "catalog-pre-import-20261206-1200.db");
  const size = backup(c, dest);
  assert.ok(existsSync(dest));
  assert.ok(size > 0);
  assert.deepEqual(rowsByPath(dest, ["/photos/raw/2026-12-04/DSCF0010.RAF"]), rowsByPath(c, ["/photos/raw/2026-12-04/DSCF0010.RAF"]));
});

test("a path with an apostrophe is quoted", { skip }, () => {
  const c = makeCatalog();
  assert.equal(q("it's"), "'it''s'");
  assert.deepEqual(
    rowsByPath(c, ["/photos/raw/it's/DSCF0200.RAF"]).map((r) => r.id),
    [40],
  );
  const dest = join(c, "..", "it's", "copy.db");
  assert.ok(backup(c, dest) > 0);
});
