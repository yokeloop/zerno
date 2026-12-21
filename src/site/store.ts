// The review site's store: selections the agent pushed, their frames, and the
// photographer's decisions. Decisions are keyed by the catalog id, not by the
// selection: a frame picked in one selection is picked everywhere it shows.

import { DatabaseSync } from "node:sqlite";
import { checkEdit, describe, normalize, NO_EDIT, type Base, type Edit } from "./edit.ts";

export { checkEdit, NO_EDIT, type Edit };

export type Flag = -1 | 0 | 1;

export interface FrameIn {
  id: number;
  captured: string;
  file: string;
  place: string;
  note: string;
  group: number | null;
  w: number;
  h: number;
  v: string;
  /** the catalog's own flag and stars, used only when the site has no decision yet */
  flag: Flag;
  stars: number;
  /** the frame's start in OmaRAW's units, what the base copy was rendered with and the sliders are shown over */
  start?: Base | null;
  /** ISO, lens, aperture, shutter and the camera's film, one line */
  shot?: string | null;
}

export interface SelectionIn {
  slug: string;
  title: string;
  note: string;
  frames: FrameIn[];
}

export interface FrameOut extends Omit<FrameIn, "flag" | "stars"> {
  pos: number;
  flag: Flag;
  stars: number;
  decided: string | null;
  /** the photographer's edit, null when none */
  edit: Edit | null;
  /** "pending" until the agent carried the edit into the RAF */
  edit_state: "pending" | "applied" | null;
  /** version of the copies rendered from the RAF (<id>-r.jpg, <id>-rs.jpg), null when none */
  rv: string | null;
  start: Base | null;
  shot: string | null;
}

/** One step of a frame's history: the whole edit after it and what it changed. */
export interface Step {
  n: number;
  label: string;
  at: string;
  edit: Edit;
}

/** A version: an edit the agent rendered from the RAF, kept as <id>-r-<rv>.jpg and <id>-rs-<rv>.jpg. */
export interface Version {
  rv: string;
  at: string;
  edit: Edit;
}

export interface SelectionSummary {
  slug: string;
  title: string;
  note: string;
  created: string;
  frames: number;
  picked: number;
  rejected: number;
  decided: number;
  /** up to three frames for the library's card */
  covers?: { id: number; v: string }[];
}

export interface Decision {
  id: number;
  flag: Flag;
  stars: number;
  at: string;
  /** "site" when the photographer set it, "catalog" when it came with a push */
  source: string;
}

export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface TrackPoint {
  /** UNIX seconds of the fix */
  tst: number;
  lat: number;
  lon: number;
  /** accuracy in metres */
  acc?: number | null;
  alt?: number | null;
}

/** The location messages of an OwnTracks POST (one object or a list); everything else is left out. */
export function trackPoints(body: unknown): TrackPoint[] {
  const items = Array.isArray(body) ? body : [body];
  const ok = (v: unknown, lo: number, hi: number) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
  return items
    .filter((m: any) => m?._type === "location" && ok(m.lat, -90, 90) && ok(m.lon, -180, 180) && Number.isInteger(m.tst) && m.tst > 1e9)
    .map((m: any) => ({ tst: m.tst, lat: m.lat, lon: m.lon, acc: typeof m.acc === "number" ? m.acc : null, alt: typeof m.alt === "number" ? m.alt : null }));
}

export interface AgentItem {
  id: number;
  at: string;
  done: string | null;
  file: string;
  v: string;
  sel: string;
  rv: string | null;
}

export interface EditRow {
  id: number;
  edit: Edit;
  at: string;
  state: "pending" | "applied";
}

export class Store {
  readonly db: DatabaseSync;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS selections (slug TEXT PRIMARY KEY, title TEXT NOT NULL, note TEXT NOT NULL, created TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS frames (
        sel TEXT NOT NULL REFERENCES selections(slug) ON DELETE CASCADE, id INTEGER NOT NULL, pos INTEGER NOT NULL,
        captured TEXT NOT NULL, file TEXT NOT NULL, place TEXT NOT NULL, note TEXT NOT NULL, grp INTEGER,
        w INTEGER NOT NULL, h INTEGER NOT NULL, v TEXT NOT NULL, PRIMARY KEY (sel, id));
      CREATE TABLE IF NOT EXISTS decisions (id INTEGER PRIMARY KEY, flag INTEGER NOT NULL, stars INTEGER NOT NULL, at TEXT NOT NULL, source TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS edits (id INTEGER PRIMARY KEY, edit TEXT NOT NULL, at TEXT NOT NULL, state TEXT NOT NULL, applied_at TEXT);
      CREATE TABLE IF NOT EXISTS renders (id INTEGER PRIMARY KEY, rv TEXT NOT NULL, at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS track (tst INTEGER PRIMARY KEY, lat REAL NOT NULL, lon REAL NOT NULL, acc REAL, alt REAL, got TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS steps (id INTEGER NOT NULL, n INTEGER NOT NULL, label TEXT NOT NULL, edit TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (id, n));
      CREATE TABLE IF NOT EXISTS versions (id INTEGER NOT NULL, rv TEXT NOT NULL, edit TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (id, rv));
    `);
    const cols = (this.db.prepare("PRAGMA table_info(frames)").all() as { name: string }[]).map((c) => c.name);
    if (!cols.includes("start")) this.db.exec("ALTER TABLE frames ADD COLUMN start TEXT");
    if (!cols.includes("shot")) this.db.exec("ALTER TABLE frames ADD COLUMN shot TEXT");
  }

  /** Renders made before versions were kept: each becomes a version with the edit it was made of. Returns them for the files to be copied. */
  adoptRenders(): { id: number; rv: string }[] {
    const old = this.db
      .prepare("SELECT r.id, r.rv, r.at, e.edit FROM renders r LEFT JOIN edits e ON e.id = r.id WHERE NOT EXISTS (SELECT 1 FROM versions v WHERE v.id = r.id AND v.rv = r.rv)")
      .all() as { id: number; rv: string; at: string; edit: string | null }[];
    const ins = this.db.prepare("INSERT INTO versions (id, rv, edit, at) VALUES (?, ?, ?, ?)");
    for (const o of old) ins.run(o.id, o.rv, JSON.stringify(normalize(o.edit ? JSON.parse(o.edit) : null)), o.at);
    return old.map((o) => ({ id: o.id, rv: o.rv }));
  }

  close(): void {
    this.db.close();
  }

  /** Replace a selection's frames; seed decisions from the catalog where the site has none. */
  putSelection(sel: SelectionIn, now: string): void {
    if (!SLUG.test(sel.slug)) throw new Error(`slug "${sel.slug}": only a-z, 0-9 and hyphens`);
    this.db.exec("BEGIN");
    try {
      const old = this.db.prepare("SELECT created FROM selections WHERE slug = ?").get(sel.slug) as { created: string } | undefined;
      this.db.prepare("INSERT OR REPLACE INTO selections (slug, title, note, created) VALUES (?, ?, ?, ?)").run(sel.slug, sel.title, sel.note, old?.created ?? now);
      this.db.prepare("DELETE FROM frames WHERE sel = ?").run(sel.slug);
      const ins = this.db.prepare("INSERT INTO frames (sel, id, pos, captured, file, place, note, grp, w, h, v, start, shot) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
      const seed = this.db.prepare("INSERT OR IGNORE INTO decisions (id, flag, stars, at, source) VALUES (?, ?, ?, ?, 'catalog')");
      sel.frames.forEach((f, i) => {
        ins.run(sel.slug, f.id, i, f.captured, f.file, f.place, f.note, f.group, f.w, f.h, f.v, f.start ? JSON.stringify(f.start) : null, f.shot ?? null);
        if (f.flag !== 0 || f.stars !== 0) seed.run(f.id, f.flag, f.stars, now);
      });
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  deleteSelection(slug: string): boolean {
    this.db.prepare("DELETE FROM frames WHERE sel = ?").run(slug);
    return Number(this.db.prepare("DELETE FROM selections WHERE slug = ?").run(slug).changes) > 0;
  }

  selections(): SelectionSummary[] {
    const list = this.db
      .prepare(
        `SELECT s.slug, s.title, s.note, s.created, COUNT(f.id) AS frames,
           COALESCE(SUM(d.flag = 1), 0) AS picked, COALESCE(SUM(d.flag = -1), 0) AS rejected,
           COALESCE(SUM(d.source = 'site'), 0) AS decided
         FROM selections s LEFT JOIN frames f ON f.sel = s.slug LEFT JOIN decisions d ON d.id = f.id
         GROUP BY s.slug ORDER BY s.created DESC, s.slug`,
      )
      .all() as unknown as SelectionSummary[];
    // three frames for the card in the library: picked ones first
    const cov = this.db.prepare(
      `SELECT f.id, f.v FROM frames f LEFT JOIN decisions d ON d.id = f.id WHERE f.sel = ? AND COALESCE(d.flag, 0) >= 0
       ORDER BY COALESCE(d.flag, 0) DESC, COALESCE(d.stars, 0) DESC, f.pos LIMIT 3`,
    );
    for (const x of list) x.covers = cov.all(x.slug) as unknown as { id: number; v: string }[];
    return list;
  }

  selection(slug: string): { summary: SelectionSummary; frames: FrameOut[] } | null {
    const summary = this.selections().find((s) => s.slug === slug);
    if (!summary) return null;
    const rows = this.db
      .prepare(
        `SELECT f.id, f.pos, f.captured, f.file, f.place, f.note, f.grp AS "group", f.w, f.h, f.v, f.start, f.shot,
           COALESCE(d.flag, 0) AS flag, COALESCE(d.stars, 0) AS stars, CASE WHEN d.source = 'site' THEN d.at END AS decided,
           e.edit AS edit, e.state AS edit_state, r.rv AS rv
         FROM frames f LEFT JOIN decisions d ON d.id = f.id LEFT JOIN edits e ON e.id = f.id LEFT JOIN renders r ON r.id = f.id
         WHERE f.sel = ? ORDER BY f.pos`,
      )
      .all(slug) as any[];
    const frames = rows.map((r) => ({ ...r, edit: r.edit ? normalize(JSON.parse(r.edit)) : null, edit_state: r.edit_state ?? null, rv: r.rv ?? null, start: r.start ? JSON.parse(r.start) : null, shot: r.shot ?? null })) as FrameOut[];
    return { summary, frames };
  }

  /** The photographer's decision on one frame; only fields given change. */
  decide(id: number, change: { flag?: number; stars?: number }, now: string): Decision {
    if (!this.db.prepare("SELECT 1 FROM frames WHERE id = ? LIMIT 1").get(id)) throw new Error(`frame ${id} is in no selection`);
    if (change.flag !== undefined && ![-1, 0, 1].includes(change.flag)) throw new Error("flag is -1, 0 or 1");
    if (change.stars !== undefined && !(Number.isInteger(change.stars) && change.stars >= 0 && change.stars <= 5)) throw new Error("stars are 0 to 5");
    const cur = this.db.prepare("SELECT flag, stars FROM decisions WHERE id = ?").get(id) as { flag: number; stars: number } | undefined;
    const flag = (change.flag ?? cur?.flag ?? 0) as Flag;
    const stars = change.stars ?? cur?.stars ?? 0;
    this.db.prepare("INSERT OR REPLACE INTO decisions (id, flag, stars, at, source) VALUES (?, ?, ?, ?, 'site')").run(id, flag, stars, now);
    return { id, flag, stars, at: now, source: "site" };
  }

  /**
   * The photographer's edit of a frame; it waits for the agent until markApplied.
   * Every save is a step of the frame's history; `label` says what the step did
   * (the page knows the gesture), else it is read from the difference.
   */
  saveEdit(id: number, edit: unknown, now: string, label?: string): EditRow {
    if (!this.db.prepare("SELECT 1 FROM frames WHERE id = ? LIMIT 1").get(id)) throw new Error(`frame ${id} is in no selection`);
    const e = checkEdit(edit);
    const prev = this.db.prepare("SELECT edit FROM edits WHERE id = ?").get(id) as { edit: string } | undefined;
    const was = prev ? normalize(JSON.parse(prev.edit)) : NO_EDIT;
    if (prev && JSON.stringify(was) === JSON.stringify(e)) {
      const row = this.db.prepare("SELECT at, state FROM edits WHERE id = ?").get(id) as { at: string; state: "pending" | "applied" };
      return { id, edit: e, at: row.at, state: row.state };
    }
    const text = (typeof label === "string" && label.trim() ? label.trim().slice(0, 120) : describe(was, e));
    this.db.exec("BEGIN");
    try {
      // going back to a version already rendered needs no new render
      const v = this.db.prepare("SELECT rv FROM versions WHERE id = ? AND edit = ? ORDER BY at DESC LIMIT 1").get(id, JSON.stringify(e)) as { rv: string } | undefined;
      this.db.prepare("INSERT OR REPLACE INTO edits (id, edit, at, state, applied_at) VALUES (?, ?, ?, ?, ?)").run(id, JSON.stringify(e), now, v ? "applied" : "pending", v ? now : null);
      if (v) this.db.prepare("INSERT OR REPLACE INTO renders (id, rv, at) VALUES (?, ?, ?)").run(id, v.rv, now);
      const n = (this.db.prepare("SELECT COALESCE(MAX(n), 0) + 1 AS n FROM steps WHERE id = ?").get(id) as { n: number }).n;
      this.db.prepare("INSERT INTO steps (id, n, label, edit, at) VALUES (?, ?, ?, ?, ?)").run(id, n, text, JSON.stringify(e), now);
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
    const st = (this.db.prepare("SELECT state FROM edits WHERE id = ?").get(id) as { state: "pending" | "applied" }).state;
    return { id, edit: e, at: now, state: st };
  }

  /** What the agent has to do and did lately, for the page's Agent screen. */
  agentStatus(): { waiting: AgentItem[]; done: AgentItem[] } {
    const q = (state: string, order: string, limit: number) =>
      this.db
        .prepare(
          `SELECT e.id, e.at, e.applied_at AS done, f.file, f.v, f.sel, r.rv FROM edits e
           JOIN frames f ON f.id = e.id AND f.pos = (SELECT MIN(pos) FROM frames WHERE id = e.id AND sel = f.sel)
           LEFT JOIN renders r ON r.id = e.id WHERE e.state = ? GROUP BY e.id ORDER BY ${order} LIMIT ?`,
        )
        .all(state, limit) as unknown as AgentItem[];
    return { waiting: q("pending", "e.at", 200), done: q("applied", "e.applied_at DESC", 30) };
  }

  /** The steps of a frame's edit, newest first, and the versions rendered from the RAF, newest first. */
  history(id: number): { steps: Step[]; versions: Version[] } {
    const steps = (this.db.prepare("SELECT n, label, edit, at FROM steps WHERE id = ? ORDER BY n DESC").all(id) as any[]).map((r) => ({ n: r.n, label: r.label, at: r.at, edit: normalize(JSON.parse(r.edit)) }));
    const versions = (this.db.prepare("SELECT rv, edit, at FROM versions WHERE id = ? ORDER BY at DESC").all(id) as any[]).map((r) => ({ rv: r.rv, at: r.at, edit: normalize(JSON.parse(r.edit)) }));
    return { steps, versions };
  }

  edits(state?: "pending" | "applied"): EditRow[] {
    const rows = (state
      ? this.db.prepare("SELECT id, edit, at, state FROM edits WHERE state = ? ORDER BY at").all(state)
      : this.db.prepare("SELECT id, edit, at, state FROM edits ORDER BY at").all()) as any[];
    return rows.map((r) => ({ id: r.id, edit: JSON.parse(r.edit), at: r.at, state: r.state }));
  }

  /** The agent carried the edit saved at `at` into the RAF and uploaded its render `rv`; a newer edit stays pending. */
  markApplied(id: number, at: string, rv: string, now: string, edit?: Edit): boolean {
    this.db.prepare("INSERT OR REPLACE INTO renders (id, rv, at) VALUES (?, ?, ?)").run(id, rv, now);
    const made = edit ?? (this.db.prepare("SELECT edit FROM edits WHERE id = ?").get(id) as { edit: string } | undefined)?.edit;
    this.db.prepare("INSERT OR REPLACE INTO versions (id, rv, edit, at) VALUES (?, ?, ?, ?)").run(id, rv, typeof made === "string" ? JSON.stringify(normalize(JSON.parse(made))) : JSON.stringify(normalize(made)), now);
    const r = this.db.prepare("UPDATE edits SET state = 'applied', applied_at = ? WHERE id = ? AND at = ?").run(now, id, at);
    return Number(r.changes) > 0;
  }

  /** A point of the photographer's track (OwnTracks); a second point of the same second replaces the first. */
  addPoint(p: TrackPoint, now: string): void {
    this.db.prepare("INSERT OR REPLACE INTO track (tst, lat, lon, acc, alt, got) VALUES (?, ?, ?, ?, ?, ?)").run(p.tst, p.lat, p.lon, p.acc ?? null, p.alt ?? null, now);
  }

  /** Points between two UNIX times, inclusive, in time order. */
  track(from: number, to: number): TrackPoint[] {
    return this.db.prepare("SELECT tst, lat, lon, acc, alt FROM track WHERE tst BETWEEN ? AND ? ORDER BY tst").all(from, to) as unknown as TrackPoint[];
  }

  /** Decisions the photographer made on the site, for the agent's mirror on einstein. */
  decisions(): Decision[] {
    return this.db.prepare("SELECT id, flag, stars, at, source FROM decisions WHERE source = 'site' ORDER BY id").all() as unknown as Decision[];
  }
}
