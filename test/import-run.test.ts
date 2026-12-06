// One run of `zerno import` against a fake catalog held in arrays: the fake
// omaraw acts on those arrays and every call is recorded, so the tests see the
// order of the backup, the relinks, the imports and the applies.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AssetRow, MissingFolder } from "../src/import/catalog.ts";
import type { RawSyncRun } from "../src/import/rawsync.ts";
import type { Tags } from "../src/import/recipes.ts";
import { runImport, type ImportDeps, type ImportState } from "../src/import/run.ts";
import { OmarawOpen, type Answer, type Omaraw, type Op } from "../src/omaraw.ts";

const ROOT = "/photos/raw";
const CATALOG = "/photos/catalog/catalog.db";
const STATE = "/photos/state/import-pending.json";
const NOW = new Date(2026, 11, 6, 12, 30);

const CHROME: Tags = {
  Model: "X100VI",
  FilmMode: "Classic Chrome",
  Saturation: "0 (normal)",
  ColorChromeEffect: "Strong",
  ColorChromeFXBlue: "Weak",
  WhiteBalanceFineTune: "Red +0, Blue +40",
  AutoDynamicRange: "200%",
};
const NEG_STRONG: Tags = {
  Model: "X100VI",
  FilmMode: "Classic Negative",
  Saturation: "+2 (high)",
  ColorChromeEffect: "Strong",
  ColorChromeFXBlue: "Strong",
  WhiteBalanceFineTune: "Red +0, Blue +0",
  DRangePriority: "Fixed",
  DRangePriorityAuto: "Strong",
};
const NEG_AUTO: Tags = { ...NEG_STRONG, DRangePriority: "Auto", DRangePriorityAuto: undefined };

interface Asset {
  id: number;
  folder_id: number;
  path: string;
  filename: string;
  size: number;
  captured_at: string;
  model: string;
  edit_rev: number;
  variant: number;
  params: Map<string, number>;
}

class World {
  files = new Map<string, number>([[CATALOG, 1000]]);
  dirs = new Set<string>([ROOT]);
  folders: { id: number; path: string }[] = [];
  assets: Asset[] = [];
  albums: { id: number; name: string; parent_id: number | null }[] = [];
  albumAssets: { album_id: number; asset_id: number }[] = [];
  keywords: { id: number; name: string }[] = [];
  assetKeywords: { asset_id: number; keyword_id: number }[] = [];
  tags = new Map<string, Tags>();
  state: ImportState | null = null;
  calls: string[] = [];
  applies: { photo?: number; ops: Op[] }[] = [];
  out: string[] = [];
  running = false;
  starts: string | null = null;
  copy: { name: string; day: string; size: number }[] = [];
  duplicates = 0;
  nextId = 100;

  addFile(path: string, size: number): void {
    this.files.set(path, size);
    for (let d = dirname(path); d.startsWith(ROOT); d = dirname(d)) this.dirs.add(d);
  }

  /** A frame already in the catalog, with its file. */
  catalogued(path: string, size: number, tags: Tags, editRev = 0): Asset {
    this.addFile(path, size);
    this.tags.set(basename(path), tags);
    return this.addAsset(path, size, editRev);
  }

  addAsset(path: string, size: number, editRev = 0): Asset {
    let folder = this.folders.find((f) => f.path === dirname(path));
    if (!folder) {
      folder = { id: this.folders.length + 1, path: dirname(path) };
      this.folders.push(folder);
    }
    const day = basename(dirname(path)).match(/^\d{4}-\d{2}-\d{2}$/)?.[0] ?? "2026-12-04";
    const a: Asset = {
      id: this.nextId++,
      folder_id: folder.id,
      path,
      filename: basename(path),
      size,
      captured_at: `${day}T10:00:00`,
      model: "X100VI",
      edit_rev: editRev,
      variant: 0,
      params: new Map(),
    };
    this.assets.push(a);
    return a;
  }

  /** A frame the card holds and raw-sync copies on this run. */
  onCard(name: string, day: string, size: number, tags: Tags): void {
    this.copy.push({ name, day, size });
    this.tags.set(name, tags);
  }

  omaraw(): Omaraw {
    const w = this;
    return {
      catalog: CATALOG,
      run: (args) => {
        w.calls.push(`run ${args.join(" ")}`);
        return { ok: true };
      },
      apply: (doc) => {
        w.calls.push(`apply ${doc.ops.map((o) => o.op).join(",")}`);
        w.applies.push(doc);
        w.act(doc);
        return { ok: true };
      },
      inspect: (photo) => {
        w.calls.push(`inspect ${photo}`);
        const a = w.assets.find((x) => x.id === photo)!;
        return { ok: true, develop: { params: [...a.params].map(([k, value]) => ({ op: k.split(".")[0], field: k.split(".")[1], value })) } } as Answer;
      },
      starts: () => w.starts,
      running: () => w.running,
    };
  }

  act(doc: { photo?: number; ops: Op[] }): void {
    if (this.running) throw new OmarawOpen("Its Develop data is already open in another OmaRAW window.");
    for (const o of doc.ops) {
      const args = o.args as unknown[];
      const a = this.assets.find((x) => x.id === doc.photo);
      switch (o.op) {
        case "catalog.createAlbum":
          this.albums.push({ id: this.albums.length + 1, name: args[0] as string, parent_id: args[1] as number });
          break;
        case "catalog.addSelectionToAlbum":
          this.albumAssets.push({ album_id: args[0] as number, asset_id: a!.id });
          break;
        case "catalog.addKeyword": {
          let k = this.keywords.find((x) => x.name === args[0]);
          if (!k) this.keywords.push((k = { id: this.keywords.length + 1, name: args[0] as string }));
          this.assetKeywords.push({ asset_id: a!.id, keyword_id: k.id });
          break;
        }
        case "engine.setParam":
          a!.edit_rev++;
          a!.params.set(`${args[0]}.${args[1]}`, args[2] as number);
          break;
        case "catalog.relinkFolder": {
          const [id, to] = args as [number, string];
          const f = this.folders.find((x) => x.id === id)!;
          f.path = to;
          for (const x of this.assets) if (x.folder_id === f.id) x.path = join(to, x.filename);
          break;
        }
        default:
          throw new Error(`fake omaraw: unknown op ${o.op}`);
      }
    }
  }

  deps(): ImportDeps {
    const w = this;
    const rows = (paths: string[]): AssetRow[] =>
      w.assets.filter((a) => a.variant === 0 && paths.includes(a.path)).map((a) => ({ id: a.id, path: a.path, edit_rev: a.edit_rev, model: a.model }));
    return {
      catalog: CATALOG,
      destRoot: ROOT,
      statePath: STATE,
      card: "/photos/card",
      now: () => NOW,
      out: (m) => w.out.push(m),
      rawSync: (_card, root): RawSyncRun => {
        w.calls.push("rawSync");
        const copied = [];
        for (const c of w.copy) {
          const path = join(root, c.day, c.name);
          if (w.files.get(path) === c.size) {
            w.duplicates++;
            continue;
          }
          w.addFile(path, c.size);
          copied.push({ name: c.name, day: c.day });
        }
        const r = { copied, scanned: w.copy.length, duplicates: w.copy.length - copied.length, collisions: 0, warnings: [] };
        w.copy = [];
        return r;
      },
      readTags: (files) => new Map(files.map((f) => [f, w.tags.get(basename(f)) ?? {}])),
      omaraw: w.omaraw(),
      importDay: (_o, dir, files) => {
        w.calls.push(`importDay ${dir}`);
        if (w.running) throw new OmarawOpen("Its Develop data is already open in another OmaRAW window.");
        for (const f of files) w.addAsset(f, w.files.get(f)!);
      },
      rowsByPath: (_c, paths) => rows(paths),
      twin: (_c, name, size, day, notPath) =>
        w.assets.find((a) => a.filename === name && a.size === size && a.captured_at.slice(0, 10) === day && a.path !== notPath)?.path ?? null,
      missingFolders: (_c, root, isDir): MissingFolder[] =>
        w.folders
          .filter((f) => f.path.startsWith(`${root}/`) && w.assets.some((a) => a.folder_id === f.id) && !isDir(f.path))
          .map((f) => ({ ...f, files: w.assets.filter((a) => a.folder_id === f.id).map((a) => ({ filename: a.filename, size: a.size })) })),
      findAlbum: (_c, name, parentId) => w.albums.find((a) => a.name === name && (a.parent_id ?? 0) === (parentId ?? 0))?.id ?? null,
      inAlbum: (_c, albumId, ids) => new Set(w.albumAssets.filter((x) => x.album_id === albumId && ids.includes(x.asset_id)).map((x) => x.asset_id)),
      withKeyword: (_c, keyword, ids) => {
        const k = w.keywords.find((x) => x.name === keyword);
        return new Set(w.assetKeywords.filter((x) => x.keyword_id === k?.id && ids.includes(x.asset_id)).map((x) => x.asset_id));
      },
      backup: (_c, dest) => {
        w.calls.push(`backup ${dest}`);
        return 1000;
      },
      exists: (p) => w.files.has(p) || w.dirs.has(p) || (p === STATE && w.state !== null),
      isDir: (p) => w.dirs.has(p),
      listDirs: () => [...w.dirs].filter((d) => d !== ROOT),
      size: (p) => w.files.get(p)!,
      listFiles: (dir) => [...w.files.keys()].filter((f) => dirname(f) === dir),
      unlink: (p) => {
        w.calls.push(`unlink ${p}`);
        if (p === STATE) w.state = null;
        else w.files.delete(p);
      },
      rmdir: (p) => {
        if (![...w.files.keys()].some((f) => dirname(f) === p)) {
          w.calls.push(`rmdir ${p}`);
          w.dirs.delete(p);
        }
      },
      readState: () => w.state,
      writeState: (_p, s) => {
        w.state = { date: s.date, files: [...s.files] };
      },
    };
  }

  albumId(name: string, parent: number): number | undefined {
    return this.albums.find((a) => a.name === name && (a.parent_id ?? 0) === parent)?.id;
  }

  albumsOf(id: number): number[] {
    return this.albumAssets.filter((x) => x.asset_id === id).map((x) => x.album_id);
  }

  keywordsOf(id: number): string[] {
    return this.assetKeywords.filter((x) => x.asset_id === id).map((x) => this.keywords.find((k) => k.id === x.keyword_id)!.name);
  }

  byName(name: string): Asset {
    return this.assets.find((a) => a.filename === name)!;
  }
}

const engineOps = (doc: { ops: Op[] }) => doc.ops.filter((o) => o.op.startsWith("engine."));

test("import: new frames go into the import album, the day albums and the keyword", async () => {
  const w = new World();
  w.onCard("DSCF0001.RAF", "2026-12-03", 10, CHROME);
  w.onCard("DSCF0002.RAF", "2026-12-03", 11, NEG_AUTO);
  w.onCard("DSCF0003.RAF", "2026-12-04", 12, NEG_STRONG);
  assert.equal(await runImport(w.deps()), true);
  const imp = w.albumId("Import 2026-12-06 — Fuji card", 0)!;
  const byDay = w.albumId("По дням", 0)!;
  const month = w.albumId("2026-12", byDay)!;
  const d3 = w.albumId("2026-12-03", month)!;
  const d4 = w.albumId("2026-12-04", month)!;
  assert.ok(imp && byDay && month && d3 && d4);
  assert.equal(w.albums.length, 5);
  assert.equal(w.applies.filter((a) => a.ops.some((o) => o.op === "catalog.createAlbum")).length, 5);
  for (const [name, day] of [["DSCF0001.RAF", d3], ["DSCF0002.RAF", d3], ["DSCF0003.RAF", d4]] as const) {
    assert.deepEqual(w.albumsOf(w.byName(name).id).sort(), [imp, day].sort(), name);
    assert.deepEqual(w.keywordsOf(w.byName(name).id), ["import-2026-12-06"], name);
  }
  const backups = w.calls.filter((c) => c.startsWith("backup"));
  assert.deepEqual(backups, ["backup /photos/catalog/backups/catalog-pre-import-20261206-1230.db"]);
  assert.ok(w.calls.indexOf(backups[0]) < w.calls.findIndex((c) => c.startsWith("apply") || c.startsWith("importDay")));
  assert.ok(w.out.includes("  backup: /photos/catalog/backups/catalog-pre-import-20261206-1230.db (1000B)"), w.out.join("\n"));
  assert.ok(w.out.includes('  albums: "Import 2026-12-06 — Fuji card", 2026-12-03 (2), 2026-12-04 (1); keyword import-2026-12-06'), w.out.join("\n"));
  assert.ok(w.out.includes("  copied: 3 new, 0 already in /photos/raw, 0 collisions"), w.out.join("\n"));
  assert.ok(w.out.some((l) => l.startsWith("  catalog: 3 frames added (ids ")), w.out.join("\n"));
  assert.ok(w.out.includes("  places: not set — the agent sets them after the import"));
  assert.equal(w.state, null);
});

test("import: a known recipe gets its values, by setParam", async () => {
  const w = new World();
  w.onCard("DSCF0001.RAF", "2026-12-03", 10, CHROME);
  w.onCard("DSCF0002.RAF", "2026-12-03", 11, NEG_STRONG);
  await runImport(w.deps());
  const chrome = w.applies.find((a) => a.photo === w.byName("DSCF0001.RAF").id && engineOps(a).length)!;
  assert.deepEqual(engineOps(chrome).map((o) => o.args), [
    ["exposure", "compensate_exposure_bias", 0],
    ["sigmoid", "middle_grey_contrast", 1.8],
    ["colorbalancergb", "chroma_global", -0.22],
  ]);
  const neg = w.applies.find((a) => a.photo === w.byName("DSCF0002.RAF").id && engineOps(a).length)!;
  assert.deepEqual(engineOps(neg).map((o) => o.args), [
    ["exposure", "compensate_exposure_bias", 0],
    ["exposure", "exposure", 3.0],
    ["sigmoid", "middle_grey_contrast", 1.3],
    ["colorbalancergb", "chroma_global", 0.25],
  ]);
  assert.ok(engineOps(chrome).every((o) => o.op === "engine.setParam"));
  assert.ok(!w.applies.some((a) => a.ops.some((o) => /preset/i.test(o.op))));
  assert.ok(w.out.includes("  start values: Classic Chrome — 1 frames"), w.out.join("\n"));
  assert.ok(w.out.includes("  start values: Classic Negative, D-Range Priority Strong — 1 frames"), w.out.join("\n"));
  assert.deepEqual(w.calls.filter((c) => c.startsWith("inspect")).length, 2);
});

test("import: another recipe is named and its frame gets catalog ops only", async () => {
  const w = new World();
  w.onCard("DSCF4988.RAF", "2026-12-03", 10, NEG_AUTO);
  await runImport(w.deps());
  const id = w.byName("DSCF4988.RAF").id;
  const mine = w.applies.filter((a) => a.photo === id && !a.ops.some((o) => o.op === "catalog.createAlbum"));
  assert.equal(mine.length, 1);
  assert.deepEqual(engineOps(mine[0]), []);
  assert.equal(w.byName("DSCF4988.RAF").edit_rev, 0);
  assert.ok(
    w.out.some((l) => l.startsWith("  recipe not known: Classic Negative, Color Chrome Strong, D-Range Priority Auto — 1 frames (DSCF4988.RAF); nothing changed in them.")),
    w.out.join("\n"),
  );
});

test("import: an edited frame keeps its edit", async () => {
  const w = new World();
  // A frame a failed run left in the state file, edited by hand in between.
  const a = w.catalogued(`${ROOT}/2026-12-03/DSCF0001.RAF`, 10, CHROME, 2);
  w.state = { date: "2026-12-06", files: [a.path] };
  await runImport(w.deps());
  assert.ok(!w.applies.some((x) => x.photo === a.id && engineOps(x).length));
  assert.equal(a.edit_rev, 2);
  assert.ok(w.out.includes("  edited already, start values not set: DSCF0001.RAF"), w.out.join("\n"));
});

test("import: a second run adds nothing", async () => {
  const w = new World();
  w.onCard("DSCF0001.RAF", "2026-12-03", 10, CHROME);
  await runImport(w.deps());
  const counts = [w.assets.length, w.albumAssets.length, w.assetKeywords.length];
  w.calls = [];
  w.applies = [];
  w.out = [];
  w.onCard("DSCF0001.RAF", "2026-12-03", 10, CHROME);
  assert.equal(await runImport(w.deps()), true);
  assert.deepEqual(w.calls, ["rawSync"]);
  assert.deepEqual(w.out, ["zerno import: nothing new on the card (1 frames already in /photos/raw); catalog not changed"]);
  assert.deepEqual([w.assets.length, w.albumAssets.length, w.assetKeywords.length], counts);
});

test("import: a moved day folder is relinked", async () => {
  const w = new World();
  const a = w.catalogued(`${ROOT}/2026-12-04/DSCF0010.RAF`, 30, CHROME, 1);
  const b = w.catalogued(`${ROOT}/2026-12-04/DSCF0011.RAF`, 31, CHROME, 1);
  // The folder moves to trip/2026-12-04.
  for (const x of [a, b]) {
    w.files.delete(x.path);
    w.addFile(`${ROOT}/trip/2026-12-04/${x.filename}`, x.size);
  }
  w.dirs.delete(`${ROOT}/2026-12-04`);
  await runImport(w.deps());
  const relinks = w.applies.filter((x) => x.ops.some((o) => o.op === "catalog.relinkFolder"));
  assert.equal(relinks.length, 1);
  assert.deepEqual(relinks[0].ops[0].args, [w.folders.find((f) => f.path === `${ROOT}/trip/2026-12-04`)!.id, `${ROOT}/trip/2026-12-04`]);
  assert.ok(w.calls.findIndex((c) => c.startsWith("backup")) < w.calls.findIndex((c) => c.startsWith("apply")));
  assert.ok(w.out.includes(`  relinked: ${ROOT}/2026-12-04 -> ${ROOT}/trip/2026-12-04 (2 frames)`), w.out.join("\n"));
  assert.equal(a.path, `${ROOT}/trip/2026-12-04/DSCF0010.RAF`);
});

test("import: a frame of a moved folder copied again from the card is removed", async () => {
  const w = new World();
  const a = w.catalogued(`${ROOT}/2026-12-04/DSCF0010.RAF`, 30, CHROME, 1);
  w.files.delete(a.path);
  w.addFile(`${ROOT}/trip/2026-12-04/DSCF0010.RAF`, 30);
  w.dirs.delete(`${ROOT}/2026-12-04`);
  w.onCard("DSCF0010.RAF", "2026-12-04", 30, CHROME);
  await runImport(w.deps());
  assert.ok(w.calls.includes(`unlink ${ROOT}/2026-12-04/DSCF0010.RAF`), w.calls.join("\n"));
  assert.ok(w.calls.includes(`rmdir ${ROOT}/2026-12-04`), w.calls.join("\n"));
  assert.ok(!w.calls.some((c) => c.startsWith("importDay")));
  assert.equal(w.assets.length, 1);
  assert.ok(
    w.out.includes(`  already in the catalog: DSCF0010.RAF at ${ROOT}/trip/2026-12-04/DSCF0010.RAF; the fresh copy removed`),
    w.out.join("\n"),
  );
});

test("import: a day folder with a file left out by hand stops the run before any import", async () => {
  const w = new World();
  // In the day folder already, not in the catalog, not copied by this run.
  w.addFile(`${ROOT}/2026-12-03/DSCF0099.RAF`, 99);
  w.onCard("DSCF0001.RAF", "2026-12-03", 10, CHROME);
  await assert.rejects(
    runImport(w.deps()),
    (e: Error) =>
      e.message ===
      `${ROOT}/2026-12-03 holds 1 files the catalog does not hold and this run did not copy: DSCF0099.RAF; omaraw imports a whole folder, so move them out of it and run the command again`,
  );
  assert.ok(!w.calls.some((c) => c.startsWith("importDay")));
  assert.equal(w.assets.length, 0);
  assert.deepEqual(w.state?.files, [`${ROOT}/2026-12-03/DSCF0001.RAF`]);
});

test("import: an open OmaRAW stops the run before anything is written", async () => {
  const w = new World();
  w.running = true;
  w.onCard("DSCF0001.RAF", "2026-12-03", 10, CHROME);
  await assert.rejects(runImport(w.deps()), (e: Error) => e.message === "OmaRAW is open — close OmaRAW and run the command again; nothing was changed");
  assert.ok(!w.calls.includes("rawSync"));
  assert.deepEqual(w.calls, []);
});

test("import: omaraw that does not start stops the run", async () => {
  const w = new World();
  w.starts = "omaraw: error while loading shared libraries: libopencv_core.so.413";
  await assert.rejects(runImport(w.deps()), (e: Error) =>
    e.message.startsWith("omaraw does not start (omaraw: error while loading shared libraries") && e.message.endsWith(" — nothing was changed"),
  );
  assert.deepEqual(w.calls, []);
});

test("import: a run that failed after the copy is finished by the next one", async () => {
  const w = new World();
  // The first run added the first file and put it into its albums, then stopped.
  w.onCard("DSCF0001.RAF", "2026-12-03", 10, CHROME);
  await runImport(w.deps());
  const first = w.byName("DSCF0001.RAF");
  w.addFile(`${ROOT}/2026-12-03/DSCF0002.RAF`, 11);
  w.tags.set("DSCF0002.RAF", NEG_AUTO);
  w.state = { date: "2026-12-06", files: [first.path, `${ROOT}/2026-12-03/DSCF0002.RAF`] };
  w.calls = [];
  w.applies = [];
  await runImport(w.deps());
  assert.deepEqual(w.calls.filter((c) => c.startsWith("importDay")), [`importDay ${ROOT}/2026-12-03`]);
  const second = w.byName("DSCF0002.RAF");
  const imp = w.albumId("Import 2026-12-06 — Fuji card", 0)!;
  for (const x of [first, second]) {
    assert.equal(w.albumsOf(x.id).length, 2, x.filename);
    assert.ok(w.albumsOf(x.id).includes(imp));
    assert.deepEqual(w.keywordsOf(x.id), ["import-2026-12-06"]);
  }
  assert.ok(!w.applies.some((a) => a.photo === first.id), "the first frame has no op due");
  assert.equal(w.state, null);
});

test("zerno import stops on a missing catalog", () => {
  const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), "zerno-import-"));
  const missing = join(dir, "no-catalog.db");
  const run = (args: string[]) =>
    spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", cli, ...args], {
      env: { ...process.env, ZERNO_CATALOG: missing, RAW_SYNC_DEST: join(dir, "raw"), ZERNO_STATE: join(dir, "state") },
      encoding: "utf8",
    });
  const r = run(["import"]);
  assert.equal(r.status, 1);
  assert.equal(r.stdout, "");
  assert.equal(r.stderr, `zerno: catalog not found: ${missing}\n`);
  const help = run(["import", "--help"]);
  assert.equal(help.status, 0);
  assert.ok(help.stdout.startsWith("zerno import [<card>]"), help.stdout);
});
