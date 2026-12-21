// The review site's store: selections the agent pushed, their frames, and the
// photographer's decisions. Decisions are keyed by the catalog id, not by the
// selection: a frame picked in one selection is picked everywhere it shows.

import { DatabaseSync } from "node:sqlite";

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

/**
 * The photographer's edit of one frame, in what the site shows: `turn` quarter turns
 * clockwise from the frame as it opens, `angle` degrees clockwise for the horizon (the
 * empty corners are cut keeping the proportions), `crop` left, top, right, bottom in
 * fractions of the turned and levelled picture, `exposure` in EV over the agent's start,
 * `contrast` and `saturation` -100..100 over it. The agent carries it into the RAF.
 */
export interface Edit {
  turn: number;
  angle: number;
  crop: { l: number; t: number; r: number; b: number } | null;
  exposure: number;
  contrast: number;
  saturation: number;
}

export const NO_EDIT: Edit = { turn: 0, angle: 0, crop: null, exposure: 0, contrast: 0, saturation: 0 };

export function checkEdit(x: any): Edit {
  const num = (v: any, lo: number, hi: number, what: string) => {
    if (typeof v !== "number" || !Number.isFinite(v) || v < lo || v > hi) throw new Error(`edit: ${what} is ${lo} to ${hi}`);
    return v;
  };
  if (!x || typeof x !== "object") throw new Error("edit: not an object");
  if (!Number.isInteger(x.turn) || x.turn < 0 || x.turn > 3) throw new Error("edit: turn is 0 to 3");
  let crop: Edit["crop"] = null;
  if (x.crop !== null && x.crop !== undefined) {
    const c = x.crop;
    const l = num(c.l, 0, 1, "crop.l"), t = num(c.t, 0, 1, "crop.t"), r = num(c.r, 0, 1, "crop.r"), b = num(c.b, 0, 1, "crop.b");
    if (r - l < 0.05 || b - t < 0.05) throw new Error("edit: the crop is too small");
    crop = l === 0 && t === 0 && r === 1 && b === 1 ? null : { l, t, r, b };
  }
  return {
    turn: x.turn,
    angle: num(x.angle, -45, 45, "angle"),
    crop,
    exposure: num(x.exposure, -3, 3, "exposure"),
    contrast: num(x.contrast, -100, 100, "contrast"),
    saturation: num(x.saturation, -100, 100, "saturation"),
  };
}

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
    `);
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
      const ins = this.db.prepare("INSERT INTO frames (sel, id, pos, captured, file, place, note, grp, w, h, v) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
      const seed = this.db.prepare("INSERT OR IGNORE INTO decisions (id, flag, stars, at, source) VALUES (?, ?, ?, ?, 'catalog')");
      sel.frames.forEach((f, i) => {
        ins.run(sel.slug, f.id, i, f.captured, f.file, f.place, f.note, f.group, f.w, f.h, f.v);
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
    return this.db
      .prepare(
        `SELECT s.slug, s.title, s.note, s.created, COUNT(f.id) AS frames,
           COALESCE(SUM(d.flag = 1), 0) AS picked, COALESCE(SUM(d.flag = -1), 0) AS rejected,
           COALESCE(SUM(d.source = 'site'), 0) AS decided
         FROM selections s LEFT JOIN frames f ON f.sel = s.slug LEFT JOIN decisions d ON d.id = f.id
         GROUP BY s.slug ORDER BY s.created DESC, s.slug`,
      )
      .all() as unknown as SelectionSummary[];
  }

  selection(slug: string): { summary: SelectionSummary; frames: FrameOut[] } | null {
    const summary = this.selections().find((s) => s.slug === slug);
    if (!summary) return null;
    const rows = this.db
      .prepare(
        `SELECT f.id, f.pos, f.captured, f.file, f.place, f.note, f.grp AS "group", f.w, f.h, f.v,
           COALESCE(d.flag, 0) AS flag, COALESCE(d.stars, 0) AS stars, CASE WHEN d.source = 'site' THEN d.at END AS decided,
           e.edit AS edit, e.state AS edit_state, r.rv AS rv
         FROM frames f LEFT JOIN decisions d ON d.id = f.id LEFT JOIN edits e ON e.id = f.id LEFT JOIN renders r ON r.id = f.id
         WHERE f.sel = ? ORDER BY f.pos`,
      )
      .all(slug) as any[];
    const frames = rows.map((r) => ({ ...r, edit: r.edit ? (JSON.parse(r.edit) as Edit) : null, edit_state: r.edit_state ?? null, rv: r.rv ?? null })) as FrameOut[];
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

  /** The photographer's edit of a frame; it waits for the agent until markApplied. */
  saveEdit(id: number, edit: unknown, now: string): EditRow {
    if (!this.db.prepare("SELECT 1 FROM frames WHERE id = ? LIMIT 1").get(id)) throw new Error(`frame ${id} is in no selection`);
    const e = checkEdit(edit);
    this.db.prepare("INSERT OR REPLACE INTO edits (id, edit, at, state, applied_at) VALUES (?, ?, ?, 'pending', NULL)").run(id, JSON.stringify(e), now);
    return { id, edit: e, at: now, state: "pending" };
  }

  edits(state?: "pending" | "applied"): EditRow[] {
    const rows = (state
      ? this.db.prepare("SELECT id, edit, at, state FROM edits WHERE state = ? ORDER BY at").all(state)
      : this.db.prepare("SELECT id, edit, at, state FROM edits ORDER BY at").all()) as any[];
    return rows.map((r) => ({ id: r.id, edit: JSON.parse(r.edit), at: r.at, state: r.state }));
  }

  /** The agent carried the edit saved at `at` into the RAF and uploaded its render `rv`; a newer edit stays pending. */
  markApplied(id: number, at: string, rv: string, now: string): boolean {
    this.db.prepare("INSERT OR REPLACE INTO renders (id, rv, at) VALUES (?, ?, ?)").run(id, rv, now);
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
