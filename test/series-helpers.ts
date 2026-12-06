// A Catalog and SeriesDeps for the tests of zerno series: no OmaRAW, no magick.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Op } from "../src/omaraw.ts";
import type { Catalog, CatalogRow } from "../src/series/catalog.ts";
import type { SeriesDeps } from "../src/series/deps.ts";
import { prepare } from "../src/series/prepare.ts";
import { latestRun } from "../src/series/run.ts";

export type FakeCatalog = Catalog & { calls: { id: number; ops: Op[] }[]; lists: string[][]; states: Map<number, any> };

const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v));

/**
 * Answers list and inspect from its arguments and records every apply. A snapshot
 * gets a counter id and the frame's current historyEnd; setParam and setCrop change
 * the frame's state and raise historyEnd by one; jumpHistory returns the state of
 * that position.
 */
export function fakeCatalog(rows: CatalogRow[], inspects: Record<number, any>): FakeCatalog {
  const states = new Map<number, any>(Object.entries(inspects).map(([id, a]) => [Number(id), copy(a)]));
  const past = new Map<number, Map<number, any>>();
  let snapshot = 0;
  const remember = (id: number) => {
    const s = states.get(id);
    if (!past.has(id)) past.set(id, new Map());
    past.get(id)!.set(s.develop.historyEnd, copy(s));
  };
  const cat: FakeCatalog = {
    calls: [],
    lists: [],
    states,
    path: "/photos/catalog.db",
    list: (filter) => {
      cat.lists.push(filter);
      return copy(rows);
    },
    inspect: (id) => {
      const s = states.get(id);
      if (!s) throw new Error(`no inspect for ${id}`);
      return copy(s);
    },
    apply: (id, ops) => {
      cat.calls.push({ id, ops: copy(ops) });
      const s = states.get(id);
      if (s) remember(id);
      const results = ops.map((o) => {
        const args = o.args as unknown[];
        switch (o.op) {
          case "catalog.saveSnapshot":
            return { result: ++snapshot };
          case "catalog.snapshots":
            return { result: [{ id: snapshot, historyEnd: s.develop.historyEnd }] };
          case "engine.setParam": {
            const [op, field, value] = args as [string, string, number];
            const row = s.develop.params.find((p: any) => p.op === op && p.field === field);
            if (row) Object.assign(row, { value, enabled: true });
            else s.develop.params.push({ op, field, value, enabled: true });
            s.develop.historyEnd++;
            remember(id);
            return {};
          }
          case "engine.setCrop": {
            const [cx, cy, cw, ch] = args as number[];
            Object.assign(s.develop.crop, { cx, cy, cw, ch, enabled: true });
            s.develop.historyEnd++;
            remember(id);
            return {};
          }
          case "engine.jumpHistory": {
            const back = past.get(id)?.get(args[0] as number);
            if (back) states.set(id, copy(back));
            else states.get(id).develop.historyEnd = args[0];
            return {};
          }
          default:
            return {};
        }
      });
      return { historyEnd: states.get(id)?.develop.historyEnd ?? null, results };
    },
  };
  return cat;
}

export type FakeDeps = SeriesDeps & { lines: string[]; execs: { cmd: string; args: string[] }[] };

export function fakeDeps(root: string, catalog: Catalog): FakeDeps {
  const deps: FakeDeps = {
    catalog,
    root,
    lines: [],
    execs: [],
    exec: (cmd, args) => {
      deps.execs.push({ cmd, args });
      const out = args[args.length - 1];
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, Buffer.alloc(100));
    },
    identify: (_dir, name) => ({ name, format: "JPEG", width: 1440, height: 1800, colorspace: "sRGB", bytes: 100 }),
    taken: async () => ["2026-12-12"],
    check: () => ({ errors: [], warnings: [] }),
    now: () => new Date("2026-12-06T05:00:00Z"),
    out: (line) => deps.lines.push(line),
  };
  return deps;
}

/** 25 frames, ids 1…25, captured in the reverse order of their ids. */
export function rows25() {
  return Array.from({ length: 25 }, (_, i) => ({
    id: i + 1,
    filename: `DSCF${String(i + 1).padStart(4, "0")}.RAF`,
    path: `/photos/raw/DSCF${String(i + 1).padStart(4, "0")}.RAF`,
    capturedIso: `2026-12-05T10:${String(59 - i).padStart(2, "0")}:00`,
  }));
}

/** A prepared run of the given frames with filled decisions; returns its folder. */
export function preparedRun(rows: ReturnType<typeof rows25>, inspects: Record<number, any>, edit?: (d: any) => void) {
  const root = mkdtempSync(join(tmpdir(), "zerno-"));
  const cat = fakeCatalog(rows, inspects);
  const deps = fakeDeps(root, cat);
  prepare(deps, {});
  const dir = latestRun(root)!;
  const path = join(dir, "decisions.json");
  const d = JSON.parse(readFileSync(path, "utf8"));
  d.series = "Check";
  d.slug = "check";
  for (const [id, e] of Object.entries<any>(d.frames)) {
    e.caption = `Frame ${id} by the sea`;
    if (e.rotation !== null) e.rotation = 1.5;
    if (e.crop) e.crop = { x: 0.5, y: 0.4, size: 0.9 };
  }
  edit?.(d);
  writeFileSync(path, JSON.stringify(d));
  cat.calls.length = 0;
  deps.lines.length = 0;
  deps.execs.length = 0;
  return { root, dir, cat, deps };
}
