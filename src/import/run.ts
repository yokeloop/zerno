// One run of `zerno import`: relink the day folders moved inside the RAW root,
// copy the new frames of the card with raw-sync, back the catalog up, add the
// frames, put them into the import album and the day albums, add the keyword,
// write the start values of a known recipe on frames nobody edited, and name
// every other recipe without touching its frames. A run that stopped after the
// copy leaves its files in the state file, and the next run finishes them.

import { basename, dirname, join } from "node:path";
import { OmarawDown, OmarawOpen, preflight, readParam, stopLine, type Omaraw, type Op } from "../omaraw.ts";
import type { AssetRow, MissingFolder } from "./catalog.ts";
import { backupPath } from "./config.ts";
import type { RawSyncRun } from "./rawsync.ts";
import { describe, matchRecipe, MODEL, type Recipe, type Tags } from "./recipes.ts";

export interface ImportState {
  date: string;
  files: string[];
}

export interface ImportDeps {
  catalog: string;
  destRoot: string;
  statePath: string;
  card: string | undefined;
  now: () => Date;
  out: (msg: string) => void;
  rawSync: (card: string | undefined, destRoot: string) => RawSyncRun;
  readTags: (files: string[]) => Map<string, Tags>;
  omaraw: Omaraw;
  importDay: (o: Omaraw, dir: string, files: string[]) => void;
  rowsByPath: (catalog: string, paths: string[]) => AssetRow[];
  twin: (catalog: string, name: string, size: number, day: string, notPath: string) => string | null;
  missingFolders: (catalog: string, destRoot: string, isDir: (path: string) => boolean) => MissingFolder[];
  findAlbum: (catalog: string, name: string, parentId: number | null) => number | null;
  inAlbum: (catalog: string, albumId: number, ids: number[]) => Set<number>;
  withKeyword: (catalog: string, keyword: string, ids: number[]) => Set<number>;
  backup: (catalog: string, dest: string) => number;
  exists: (path: string) => boolean;
  isDir: (path: string) => boolean;
  /** Every directory under `root`, at any depth, as absolute paths. */
  listDirs: (root: string) => string[];
  size: (path: string) => number;
  /** The files a folder import of OmaRAW would catalogue: images of the directory and of its subfolders. */
  listFiles: (dir: string) => string[];
  unlink: (path: string) => void;
  /** Removes the directory when it is empty. */
  rmdir: (path: string) => void;
  readState: (path: string) => ImportState | null;
  writeState: (path: string, state: ImportState) => void;
}

const pad = (n: number) => String(n).padStart(2, "0");
const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function human(bytes: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${i ? v.toFixed(1) : v}${units[i]}`;
}

export async function runImport(deps: ImportDeps): Promise<boolean> {
  let changed = false;
  try {
    return run(deps, () => {
      changed = true;
    });
  } catch (e) {
    if (e instanceof OmarawDown || e instanceof OmarawOpen) throw new Error(stopLine(e, changed)!);
    throw e;
  }
}

function run(deps: ImportDeps, markChanged: () => void): boolean {
  const { catalog, destRoot, out } = deps;

  // 1. The catalog and OmaRAW.
  if (!deps.exists(catalog)) throw new Error(`catalog not found: ${catalog}`);
  preflight(deps.omaraw);

  // 2. Moved folders, read only.
  const stored = deps.exists(deps.statePath) ? deps.readState(deps.statePath) : null;
  const moves: { folder: MissingFolder; to: string }[] = [];
  const missing = deps.missingFolders(catalog, destRoot, deps.isDir);
  if (missing.length) {
    const dirs = deps.listDirs(destRoot);
    const pending = new Set((stored?.files ?? []).map((f) => dirname(f)));
    for (const folder of missing) {
      const found = dirs.filter(
        (d) =>
          !pending.has(d) &&
          folder.files.every((f) => deps.exists(join(d, f.filename)) && deps.size(join(d, f.filename)) === f.size) &&
          // A directory the catalog already holds is no new place of this folder.
          deps.rowsByPath(catalog, folder.files.map((f) => join(d, f.filename))).length === 0,
      );
      if (found.length === 1) moves.push({ folder, to: found[0] });
      else out(`  not found: ${folder.path} (${folder.files.length} frames) — moved outside ${destRoot} or split; left as it is`);
    }
  }

  // 3. The copy from the card.
  const sync = deps.rawSync(deps.card, destRoot);
  const date = stored?.date ?? localDate(deps.now());
  const copiedPaths = sync.copied.map((c) => join(destRoot, c.day, c.name));
  let files = [...new Set([...(stored?.files ?? []), ...copiedPaths])];
  const save = () => {
    if (files.length) deps.writeState(deps.statePath, { date, files });
    else if (deps.exists(deps.statePath)) deps.unlink(deps.statePath);
  };
  save();

  // 4. Nothing to do.
  if (!moves.length && !files.length) {
    out(`zerno import: nothing new on the card (${sync.duplicates} frames already in ${destRoot}); catalog not changed`);
    return true;
  }

  // 5. The backup, before the first change.
  const dest = backupPath(catalog, deps.now());
  const bytes = deps.backup(catalog, dest);
  markChanged();
  out(`  backup: ${dest} (${human(bytes)})`);

  // 6. Relink the moved folders.
  for (const { folder, to } of moves) {
    const oldRows = deps.rowsByPath(catalog, folder.files.map((f) => join(folder.path, f.filename)));
    // catalog.relinkFolder takes the id of the folders row and the new path (docs/omaraw-calls.md, section 1).
    deps.omaraw.apply({ photo: oldRows[0]?.id, ops: [{ op: "catalog.relinkFolder", args: [folder.id, to] }] });
    const now = deps.rowsByPath(catalog, folder.files.map((f) => join(to, f.filename)));
    if (now.length !== folder.files.length) throw new Error(`relink of ${folder.path} left ${folder.files.length - now.length} frames without a file`);
    out(`  relinked: ${folder.path} -> ${to} (${folder.files.length} frames)`);
  }

  // 7. Fresh copies of frames the catalog holds elsewhere, and files gone.
  const copiedNow = new Set(copiedPaths);
  const kept: string[] = [];
  for (const path of files) {
    if (!deps.exists(path)) {
      out(`  gone: ${path}`);
      continue;
    }
    if (copiedNow.has(path)) {
      const name = basename(path);
      const size = deps.size(path);
      const other = deps.twin(catalog, name, size, basename(dirname(path)), path);
      if (other !== null && deps.exists(other) && deps.size(other) === size) {
        deps.unlink(path);
        deps.rmdir(dirname(path));
        out(`  already in the catalog: ${name} at ${other}; the fresh copy removed`);
        continue;
      }
    }
    kept.push(path);
  }
  files = kept;
  save();

  // 8. Add the frames without a row, one day folder at a time.
  const byDir = new Map<string, string[]>();
  for (const f of files) byDir.set(dirname(f), [...(byDir.get(dirname(f)) ?? []), f]);
  // omaraw imports a whole folder: a file of the day folder that the catalog
  // does not hold and this run does not add would enter the catalog with them.
  // Such a file was left out by hand, so the run stops before any import.
  const toImport = new Map<string, string[]>();
  for (const [dir, paths] of byDir) {
    const have = new Set(deps.rowsByPath(catalog, paths).map((r) => r.path));
    const without = paths.filter((p) => !have.has(p));
    if (!without.length) continue;
    const ours = new Set(paths);
    const others = deps.listFiles(dir).filter((f) => !ours.has(f));
    const held = new Set(deps.rowsByPath(catalog, others).map((r) => r.path));
    const strays = others.filter((f) => !held.has(f)).map((f) => basename(f));
    if (strays.length)
      throw new Error(
        `${dir} holds ${strays.length} files the catalog does not hold and this run did not copy: ${strays.join(", ")}; omaraw imports a whole folder, so move them out of it and run the command again`,
      );
    toImport.set(dir, without);
  }
  const added: number[] = [];
  for (const [dir, without] of toImport) {
    deps.importDay(deps.omaraw, dir, without);
    const rows = deps.rowsByPath(catalog, without);
    if (rows.length !== without.length) {
      const got = new Set(rows.map((r) => r.path));
      const names = without.filter((p) => !got.has(p)).map((p) => basename(p));
      throw new Error(`OmaRAW did not add ${names.length} of ${without.length} files in ${dir}: ${names.join(", ")}`);
    }
    added.push(...rows.map((r) => r.id));
  }

  if (!files.length) {
    summary(deps, sync, date, added, new Map());
    return true;
  }
  const rows = new Map(deps.rowsByPath(catalog, files).map((r) => [r.path, r]));
  const firstId = rows.get(files[0])!.id;

  // 9. The albums.
  const ensureAlbum = (name: string, parentId: number): number => {
    const id = deps.findAlbum(catalog, name, parentId);
    if (id !== null) return id;
    deps.omaraw.apply({ photo: firstId, ops: [{ op: "catalog.createAlbum", args: [name, parentId] }] });
    const made = deps.findAlbum(catalog, name, parentId);
    if (made === null) throw new Error(`OmaRAW did not create the album ${name}`);
    return made;
  };
  const importAlbum = ensureAlbum(`Import ${date} — Fuji card`, 0);
  const byDay = ensureAlbum("По дням", 0);
  const dayAlbums = new Map<string, number>();
  for (const dir of [...byDir.keys()].sort()) {
    const day = basename(dir);
    const month = ensureAlbum(day.slice(0, 7), byDay);
    dayAlbums.set(dir, ensureAlbum(day, month));
  }

  // 10. One apply per frame, with the ops still due.
  const tags = deps.readTags(files);
  const keyword = `import-${date}`;
  const ids = [...rows.values()].map((r) => r.id);
  const inImport = deps.inAlbum(catalog, importAlbum, ids);
  const inDay = new Map([...dayAlbums].map(([dir, id]) => [dir, deps.inAlbum(catalog, id, ids)]));
  const tagged = deps.withKeyword(catalog, keyword, ids);
  const valued = new Map<string, { recipe: Recipe; paths: string[] }>();
  const unknown = new Map<string, string[]>();
  const edited: string[] = [];
  const otherCamera: string[] = [];
  const perDay = new Map<string, number>();
  for (const path of [...files]) {
    const row = rows.get(path)!;
    const day = basename(dirname(path));
    perDay.set(day, (perDay.get(day) ?? 0) + 1);
    const ops: Op[] = [];
    if (!inImport.has(row.id)) ops.push({ op: "catalog.addSelectionToAlbum", args: [importAlbum] });
    const dayAlbum = dayAlbums.get(dirname(path))!;
    if (!inDay.get(dirname(path))!.has(row.id)) ops.push({ op: "catalog.addSelectionToAlbum", args: [dayAlbum] });
    if (!tagged.has(row.id)) ops.push({ op: "catalog.addKeyword", args: [keyword] });
    const t = tags.get(path) ?? {};
    const recipe = matchRecipe(t);
    if (t.Model !== MODEL) otherCamera.push(path);
    else if (!recipe) unknown.set(describe(t), [...(unknown.get(describe(t)) ?? []), path]);
    else if (row.edit_rev > 0) edited.push(path);
    else {
      for (const [op, field, value] of recipe.values) ops.push({ op: "engine.setParam", args: [op, field, value] });
      const v = valued.get(recipe.name) ?? { recipe, paths: [] };
      v.paths.push(path);
      valued.set(recipe.name, v);
    }
    if (ops.length) deps.omaraw.apply({ photo: row.id, ops });
    files = files.filter((f) => f !== path);
    save();
  }

  // 11. The start values hold.
  const withValues = [...valued.values()].flatMap((v) => v.paths);
  const after = deps.rowsByPath(catalog, withValues);
  const held = new Set(after.filter((r) => r.edit_rev > 0).map((r) => r.path));
  const lost = withValues.filter((p) => !held.has(p));
  if (lost.length) throw new Error(`start values did not hold on ${lost.map((p) => basename(p)).join(", ")}`);
  for (const { recipe, paths } of valued.values()) {
    const answer = deps.omaraw.inspect(rows.get(paths[0])!.id, true);
    for (const [op, field, value] of recipe.values) {
      const got = readParam(answer, op, field);
      if (got === undefined || Math.abs(got - value) > 1e-6)
        throw new Error(`OmaRAW shows ${op}.${field} = ${got} on ${basename(paths[0])}, expected ${value}`);
    }
  }

  summary(deps, sync, date, added, perDay, { valued, unknown, edited, otherCamera });
  return true;
}

interface Outcome {
  valued: Map<string, { recipe: Recipe; paths: string[] }>;
  unknown: Map<string, string[]>;
  edited: string[];
  otherCamera: string[];
}

function summary(deps: ImportDeps, sync: RawSyncRun, date: string, added: number[], perDay: Map<string, number>, o?: Outcome): void {
  const out = deps.out;
  out(`  copied: ${sync.copied.length} new, ${sync.duplicates} already in ${deps.destRoot}, ${sync.collisions} collisions`);
  if (sync.collisions > 0) for (const w of sync.warnings) out(`  ${w}`);
  if (added.length) {
    const sorted = [...added].sort((a, b) => a - b);
    out(`  catalog: ${added.length} frames added (ids ${sorted[0]}–${sorted[sorted.length - 1]})`);
  }
  if (perDay.size) {
    const days = [...perDay].sort(([a], [b]) => a.localeCompare(b)).map(([d, n]) => `${d} (${n})`);
    out(`  albums: "Import ${date} — Fuji card", ${days.join(", ")}; keyword import-${date}`);
  }
  if (!o) return;
  for (const [name, v] of o.valued) out(`  start values: ${name} — ${v.paths.length} frames`);
  for (const [text, paths] of o.unknown) {
    const names = paths.map((p) => basename(p));
    const span = names.length === 1 ? names[0] : `${names[0]} … ${names[names.length - 1]}`;
    out(
      `  recipe not known: ${text} — ${names.length} frames (${span}); nothing changed in them. A match on 30 RAF and JPEG pairs from the card gives the start values of this recipe — ask the agent for it.`,
    );
  }
  if (o.edited.length) out(`  edited already, start values not set: ${o.edited.map((p) => basename(p)).join(", ")}`);
  if (o.otherCamera.length) out(`  other camera: ${o.otherCamera.length} frames, start values not set`);
  out("  places: not set — the agent sets them after the import");
}
