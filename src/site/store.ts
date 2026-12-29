// The review site's store: selections the agent pushed, their frames, and the
// photographer's decisions. A pick or a reject belongs to the frame in one selection:
// out of the graffiti is not out of the walk it was taken on. Stars, edits and renders
// belong to the frame itself and show everywhere.

import { DatabaseSync } from "node:sqlite";
import { cleanTag, firstDay, isDate, isTime, planDates, POST_FRAMES, problems, type Page, type PageOut, type PostFrame, type PostState, type Published, type Series, type SeriesPost } from "./compose.ts";
import { checkThread, openSlot, planned, type ThreadIn, type ThreadPhoto, type ThreadPost, type ThreadStats } from "./threads.ts";
import { checkEdit, describe, normalize, NO_EDIT, styleKey, type Base, type Edit } from "./edit.ts";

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
  /** "original": frames keep the camera's format (a family album); without it the crop starts at 4:5 */
  format?: "original" | null;
  frames: FrameIn[];
}

export interface FrameOut extends Omit<FrameIn, "flag" | "stars"> {
  pos: number;
  flag: Flag;
  stars: number;
  decided: string | null;
  /** the photographer's edit, null when none */
  edit: Edit | null;
  /** when the edit was saved, null when there is none */
  edited: string | null;
  /** when a frame of this selection first wore the settings this one wears now */
  since: string | null;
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

/** A frame on the card of its selection, as the photographer left it: its render, or its edit drawn over the copy. */
export type Cover = Pick<FrameOut, "id" | "v" | "w" | "h" | "edit" | "edit_state" | "rv">;

export interface SelectionSummary {
  slug: string;
  title: string;
  note: string;
  created: string;
  /** "original": the crop does not start at 4:5 */
  format: "original" | null;
  frames: number;
  picked: number;
  rejected: number;
  decided: number;
  /** when the photographer said the selection is finished and its picks may become posts */
  done: string | null;
  /** the posts made of its frames, by where they stand; null when there are none */
  posts: { published: number; queued: number; approved: number; draft: number } | null;
  /** when it is published as a page of its own */
  page: { url: string; locked: boolean; date: string } | null;
  /** up to three frames for the library's card */
  covers?: Cover[];
}

export interface Decision {
  id: number;
  flag: Flag;
  stars: number;
  at: string;
  /** "site" when the photographer set it, "catalog" when it came with a push */
  source: string;
}

/** A series as the agent drafts it: frames are catalog ids, in order. */
export interface SeriesIn {
  slug: string;
  title: string;
  idea: string;
  pool: string[];
  posts: { name: string; caption: string; place: string; tags: string[]; frames: number[] }[];
}

export interface PostChange {
  name?: string;
  caption?: string;
  place?: string;
  tags?: string[];
  /** the same frames in a new order */
  frames?: number[];
  date?: string | null;
  time?: string;
}

/** A write the state of the post does not allow; the server answers 409. */
export class Refused extends Error {
  readonly code = 409;
}

interface PostRow {
  n: number;
  rev: number;
  name: string;
  caption: string;
  place: string;
  tags: string[];
  frames: number[];
  state: PostState;
  date: string | null;
  time: string;
  off: number;
  dir: string | null;
  permalink: string | null;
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
    const hadFlags = this.db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'flags'").get() !== undefined;
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS selections (slug TEXT PRIMARY KEY, title TEXT NOT NULL, note TEXT NOT NULL, created TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS frames (
        sel TEXT NOT NULL REFERENCES selections(slug) ON DELETE CASCADE, id INTEGER NOT NULL, pos INTEGER NOT NULL,
        captured TEXT NOT NULL, file TEXT NOT NULL, place TEXT NOT NULL, note TEXT NOT NULL, grp INTEGER,
        w INTEGER NOT NULL, h INTEGER NOT NULL, v TEXT NOT NULL, PRIMARY KEY (sel, id));
      CREATE TABLE IF NOT EXISTS decisions (id INTEGER PRIMARY KEY, flag INTEGER NOT NULL, stars INTEGER NOT NULL, at TEXT NOT NULL, source TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS flags (sel TEXT NOT NULL, id INTEGER NOT NULL, flag INTEGER NOT NULL, at TEXT NOT NULL, source TEXT NOT NULL, PRIMARY KEY (sel, id));
      CREATE TABLE IF NOT EXISTS edits (id INTEGER PRIMARY KEY, edit TEXT NOT NULL, at TEXT NOT NULL, state TEXT NOT NULL, applied_at TEXT);
      CREATE TABLE IF NOT EXISTS renders (id INTEGER PRIMARY KEY, rv TEXT NOT NULL, at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS track (tst INTEGER PRIMARY KEY, lat REAL NOT NULL, lon REAL NOT NULL, acc REAL, alt REAL, got TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS steps (id INTEGER NOT NULL, n INTEGER NOT NULL, label TEXT NOT NULL, edit TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (id, n));
      CREATE TABLE IF NOT EXISTS versions (id INTEGER NOT NULL, rv TEXT NOT NULL, edit TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (id, rv));
      CREATE TABLE IF NOT EXISTS series (slug TEXT PRIMARY KEY, title TEXT NOT NULL, idea TEXT NOT NULL, pool TEXT NOT NULL, created TEXT NOT NULL, touched TEXT);
      CREATE TABLE IF NOT EXISTS posts (
        series TEXT NOT NULL REFERENCES series(slug) ON DELETE CASCADE, n INTEGER NOT NULL, rev INTEGER NOT NULL, name TEXT NOT NULL, caption TEXT NOT NULL,
        place TEXT NOT NULL, tags TEXT NOT NULL, frames TEXT NOT NULL, state TEXT NOT NULL, date TEXT, off INTEGER NOT NULL DEFAULT 0,
        dir TEXT, permalink TEXT, PRIMARY KEY (series, n));
      CREATE TABLE IF NOT EXISTS pages (slug TEXT PRIMARY KEY, title TEXT NOT NULL, url TEXT NOT NULL, locked INTEGER NOT NULL, date TEXT NOT NULL, photos INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS threads (
        n INTEGER PRIMARY KEY, name TEXT NOT NULL, text TEXT NOT NULL, topic TEXT NOT NULL, photos TEXT NOT NULL, state TEXT NOT NULL, rev INTEGER NOT NULL DEFAULT 1,
        slot TEXT, permalink TEXT, error TEXT, tries INTEGER NOT NULL DEFAULT 0, stats TEXT, at TEXT);
      CREATE TABLE IF NOT EXISTS docs (key TEXT PRIMARY KEY, json TEXT NOT NULL, at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS published (number TEXT PRIMARY KEY, title TEXT NOT NULL, date TEXT NOT NULL, permalink TEXT);
    `);
    // before 2026-12-22 a flag was the frame's, in decisions: every selection that shows it takes it over once
    if (!hadFlags)
      this.db.exec("INSERT INTO flags (sel, id, flag, at, source) SELECT f.sel, f.id, d.flag, d.at, d.source FROM frames f JOIN decisions d ON d.id = f.id");
    const cols = (this.db.prepare("PRAGMA table_info(frames)").all() as { name: string }[]).map((c) => c.name);
    if (!cols.includes("start")) this.db.exec("ALTER TABLE frames ADD COLUMN start TEXT");
    if (!(this.db.prepare("PRAGMA table_info(posts)").all() as { name: string }[]).some((c) => c.name === "time")) this.db.exec("ALTER TABLE posts ADD COLUMN time TEXT NOT NULL DEFAULT '16:20'");
    if (!(this.db.prepare("PRAGMA table_info(selections)").all() as { name: string }[]).some((c) => c.name === "done")) this.db.exec("ALTER TABLE selections ADD COLUMN done TEXT");
    if (!(this.db.prepare("PRAGMA table_info(selections)").all() as { name: string }[]).some((c) => c.name === "format")) this.db.exec("ALTER TABLE selections ADD COLUMN format TEXT");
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
      const old = this.db.prepare("SELECT created, done FROM selections WHERE slug = ?").get(sel.slug) as { created: string; done: string | null } | undefined;
      // frames the photographer has not seen open a finished selection again
      const had = new Set((this.db.prepare("SELECT id FROM frames WHERE sel = ?").all(sel.slug) as { id: number }[]).map((f) => f.id));
      const done = sel.frames.every((f) => had.has(f.id)) ? (old?.done ?? null) : null;
      this.db.prepare("INSERT OR REPLACE INTO selections (slug, title, note, created, done, format) VALUES (?, ?, ?, ?, ?, ?)").run(sel.slug, sel.title, sel.note, old?.created ?? now, done, sel.format ?? null);
      this.db.prepare("DELETE FROM frames WHERE sel = ?").run(sel.slug);
      const ins = this.db.prepare("INSERT INTO frames (sel, id, pos, captured, file, place, note, grp, w, h, v, start, shot) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
      const seed = this.db.prepare("INSERT OR IGNORE INTO decisions (id, flag, stars, at, source) VALUES (?, 0, ?, ?, 'catalog')");
      const seedFlag = this.db.prepare("INSERT OR IGNORE INTO flags (sel, id, flag, at, source) VALUES (?, ?, ?, ?, 'catalog')");
      sel.frames.forEach((f, i) => {
        ins.run(sel.slug, f.id, i, f.captured, f.file, f.place, f.note, f.group, f.w, f.h, f.v, f.start ? JSON.stringify(f.start) : null, f.shot ?? null);
        if (f.stars !== 0) seed.run(f.id, f.stars, now);
        if (f.flag !== 0) seedFlag.run(sel.slug, f.id, f.flag, now);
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
        `SELECT s.slug, s.title, s.note, s.created, s.done, s.format, COUNT(f.id) AS frames,
           COALESCE(SUM(g.flag = 1), 0) AS picked, COALESCE(SUM(g.flag = -1), 0) AS rejected,
           COALESCE(SUM(COALESCE(g.source, '') = 'site' OR (COALESCE(d.source, '') = 'site' AND d.stars > 0)), 0) AS decided
         FROM selections s LEFT JOIN frames f ON f.sel = s.slug LEFT JOIN decisions d ON d.id = f.id LEFT JOIN flags g ON g.sel = f.sel AND g.id = f.id
         GROUP BY s.slug ORDER BY s.created DESC, s.slug`,
      )
      .all() as unknown as SelectionSummary[];
    // three frames for the card in the library: the first frames of its posts, then the picked ones
    const cov = this.db.prepare(
      `SELECT f.id, f.v, f.w, f.h, e.edit, e.state AS edit_state, r.rv FROM frames f LEFT JOIN decisions d ON d.id = f.id LEFT JOIN flags g ON g.sel = f.sel AND g.id = f.id
         LEFT JOIN edits e ON e.id = f.id LEFT JOIN renders r ON r.id = f.id WHERE f.sel = ? AND COALESCE(g.flag, 0) >= 0
       ORDER BY f.id IN (SELECT value FROM json_each(?)) DESC, COALESCE(g.flag, 0) DESC, COALESCE(d.stars, 0) DESC, f.pos LIMIT 3`,
    );
    // a post belongs to the selection most of its frames were picked in
    const inSel = new Map<number, Set<string>>();
    for (const f of this.db.prepare("SELECT f.sel, f.id FROM frames f JOIN flags g ON g.sel = f.sel AND g.id = f.id WHERE g.flag = 1").all() as { sel: string; id: number }[]) inSel.set(f.id, (inSel.get(f.id) ?? new Set()).add(f.sel));
    const pages = new Map(this.pageRows().map((p) => [p.slug, p]));
    for (const x of list) {
      const p = pages.get(x.slug);
      x.posts = null;
      x.page = p ? { url: p.url, locked: p.locked, date: p.date } : null;
    }
    const opening = new Map<string, number[]>();
    for (const p of this.db.prepare("SELECT frames, state FROM posts ORDER BY series, n").all() as { frames: string; state: PostState }[]) {
      const ids = JSON.parse(p.frames) as number[], votes = new Map<string, number>();
      for (const id of ids) for (const s of inSel.get(id) ?? []) votes.set(s, (votes.get(s) ?? 0) + 1);
      const best = [...votes].sort((a, b) => b[1] - a[1])[0];
      const x = best && best[1] * 2 >= ids.length ? list.find((s) => s.slug === best[0]) : undefined;
      // what opens its posts opens its card too
      if (x) opening.set(x.slug, [...(opening.get(x.slug) ?? []), ids[0]]);
      if (x) (x.posts ??= { published: 0, queued: 0, approved: 0, draft: 0 })[p.state]++;
    }
    for (const x of list)
      x.covers = (cov.all(x.slug, JSON.stringify(opening.get(x.slug) ?? [])) as any[]).map((c) => ({ ...c, edit: c.edit ? normalize(JSON.parse(c.edit)) : null })) as Cover[];
    return list;
  }

  selection(slug: string): { summary: SelectionSummary; frames: FrameOut[] } | null {
    const summary = this.selections().find((s) => s.slug === slug);
    if (!summary) return null;
    const rows = this.db
      .prepare(
        `SELECT f.id, f.pos, f.captured, f.file, f.place, f.note, f.grp AS "group", f.w, f.h, f.v, f.start, f.shot,
           COALESCE(g.flag, 0) AS flag, COALESCE(d.stars, 0) AS stars,
           CASE WHEN g.source = 'site' THEN g.at WHEN d.source = 'site' AND d.stars > 0 THEN d.at END AS decided,
           e.edit AS edit, e.at AS edited, e.state AS edit_state, r.rv AS rv
         FROM frames f LEFT JOIN decisions d ON d.id = f.id LEFT JOIN flags g ON g.sel = f.sel AND g.id = f.id LEFT JOIN edits e ON e.id = f.id LEFT JOIN renders r ON r.id = f.id
         WHERE f.sel = ? ORDER BY f.pos`,
      )
      .all(slug) as any[];
    const first = new Map<string, string>();
    for (const s of this.db.prepare("SELECT s.edit, s.at FROM steps s JOIN frames f ON f.id = s.id WHERE f.sel = ? ORDER BY s.at").all(slug) as { edit: string; at: string }[]) {
      const k = styleKey(normalize(JSON.parse(s.edit)));
      if (k && !first.has(k)) first.set(k, s.at);
    }
    const sinceOf = (e: Edit | null, at: string | null) => { const k = styleKey(e); return k ? (first.get(k) ?? at) : null; };
    const frames = rows.map((r) => ({ ...r, edit: r.edit ? normalize(JSON.parse(r.edit)) : null, since: sinceOf(r.edit ? normalize(JSON.parse(r.edit)) : null, r.edited ?? null), edited: r.edited ?? null, edit_state: r.edit_state ?? null, rv: r.rv ?? null, start: r.start ? JSON.parse(r.start) : null, shot: r.shot ?? null })) as FrameOut[];
    return { summary, frames };
  }

  /** The photographer has finished the selection (or opens it again): the agent may take its picks for posts. */
  finish(slug: string, done: boolean, now: string): SelectionSummary {
    if (!Number(this.db.prepare("UPDATE selections SET done = ? WHERE slug = ?").run(done ? now : null, slug).changes)) throw new Error(`no selection ${slug}`);
    return this.selections().find((s) => s.slug === slug)!;
  }

  /** The photographer's decision on one frame; only fields given change. The flag is set in selection `sel`, without one in every selection that shows the frame. */
  decide(id: number, change: { flag?: number; stars?: number }, now: string, sel?: string): Decision {
    if (!this.db.prepare("SELECT 1 FROM frames WHERE id = ? LIMIT 1").get(id)) throw new Error(`frame ${id} is in no selection`);
    if (change.flag !== undefined && ![-1, 0, 1].includes(change.flag)) throw new Error("flag is -1, 0 or 1");
    if (change.stars !== undefined && !(Number.isInteger(change.stars) && change.stars >= 0 && change.stars <= 5)) throw new Error("stars are 0 to 5");
    const sels = (this.db.prepare("SELECT sel FROM frames WHERE id = ?").all(id) as { sel: string }[]).map((r) => r.sel).filter((x) => sel === undefined || x === sel);
    if (!sels.length) throw new Error(`frame ${id} is not in ${sel}`);
    if (change.flag !== undefined) for (const x of sels) this.db.prepare("INSERT OR REPLACE INTO flags (sel, id, flag, at, source) VALUES (?, ?, ?, ?, 'site')").run(x, id, change.flag, now);
    if (change.stars !== undefined)
      this.db.prepare("INSERT INTO decisions (id, flag, stars, at, source) VALUES (?, 0, ?, ?, 'site') ON CONFLICT (id) DO UPDATE SET stars = excluded.stars, at = excluded.at, source = 'site'").run(id, change.stars, now);
    const flag = ((this.db.prepare("SELECT flag FROM flags WHERE sel = ? AND id = ?").get(sels[0], id) as { flag: number } | undefined)?.flag ?? 0) as Flag;
    const stars = (this.db.prepare("SELECT stars FROM decisions WHERE id = ?").get(id) as { stars: number } | undefined)?.stars ?? 0;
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
      // an approval was given to the frame as it looked: a new edit takes it back
      for (const p of this.db.prepare("SELECT series, n, frames FROM posts WHERE state = 'approved'").all() as { series: string; n: number; frames: string }[])
        if (JSON.parse(p.frames).includes(id)) this.db.prepare("UPDATE posts SET state = 'draft', rev = rev + 1 WHERE series = ? AND n = ?").run(p.series, p.n);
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

  /** Decisions the photographer made on the site, one per frame, for the agent's mirror on einstein: picked anywhere is picked. */
  decisions(): Decision[] {
    return this.db
      .prepare(
        `WITH f AS (SELECT id, CASE WHEN MAX(flag) = 1 THEN 1 ELSE MIN(flag) END AS flag, MAX(at) AS at FROM flags WHERE source = 'site' GROUP BY id),
              s AS (SELECT id, stars, at, source FROM decisions),
              ids AS (SELECT id FROM f UNION SELECT id FROM s WHERE source = 'site')
         SELECT ids.id, COALESCE(f.flag, 0) AS flag, COALESCE(s.stars, 0) AS stars, MAX(COALESCE(f.at, ''), COALESCE(s.at, '')) AS at, 'site' AS source
         FROM ids LEFT JOIN f ON f.id = ids.id LEFT JOIN s ON s.id = ids.id ORDER BY ids.id`,
      )
      .all() as unknown as Decision[];
  }

  // --- series and their posts ---

  private tx<T>(work: () => T): T {
    this.db.exec("BEGIN");
    try {
      const r = work();
      this.db.exec("COMMIT");
      return r;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  private postRow(slug: string, n: number): PostRow {
    const r = this.db.prepare("SELECT * FROM posts WHERE series = ? AND n = ?").get(slug, n) as any;
    if (!r) throw Object.assign(new Error(`no post ${n} in ${slug}`), { code: 404 });
    return { ...r, tags: JSON.parse(r.tags), frames: JSON.parse(r.frames) };
  }

  private writeRow(slug: string, r: PostRow): void {
    this.db
      .prepare("UPDATE posts SET rev = ?, name = ?, caption = ?, place = ?, tags = ?, frames = ?, state = ?, date = ?, time = ?, off = ?, dir = ?, permalink = ? WHERE series = ? AND n = ?")
      .run(r.rev, r.name, r.caption, r.place, JSON.stringify(r.tags), JSON.stringify(r.frames), r.state, r.date, r.time, r.off, r.dir, r.permalink, slug, r.n);
  }

  /** What lies in the bucket is not changed from here: such a post is taken off the queue first. */
  private open(slug: string, n: number): PostRow {
    const r = this.postRow(slug, n);
    if (r.state === "queued") throw new Refused(`post ${n} is in the queue: take it off first`);
    if (r.state === "published") throw new Refused(`post ${n} is published`);
    return r;
  }

  /** The agent's draft. It never lands over a series the photographer has already worked on. */
  putSeries(s: SeriesIn, now: string): void {
    if (!SLUG.test(s.slug)) throw new Error(`slug "${s.slug}": only a-z, 0-9 and hyphens`);
    this.checkPosts(s.posts, s.slug);
    const old = this.db.prepare("SELECT created, touched FROM series WHERE slug = ?").get(s.slug) as { created: string; touched: string | null } | undefined;
    if (old?.touched) throw new Refused(`${s.slug}: the photographer has worked on it since ${old.touched}; change single fields instead`);
    this.tx(() => {
      this.db.prepare("DELETE FROM posts WHERE series = ?").run(s.slug);
      this.db.prepare("INSERT OR REPLACE INTO series (slug, title, idea, pool, created, touched) VALUES (?, ?, ?, ?, ?, NULL)").run(s.slug, s.title, s.idea, JSON.stringify(s.pool), old?.created ?? now);
      this.insertPosts(s.slug, s.posts, 0);
    });
  }

  /** New drafts at the end of a series: what is there, approved or not, stays as the photographer left it. */
  addPosts(slug: string, posts: SeriesIn["posts"]): void {
    const last = this.db.prepare("SELECT COUNT(*) AS k, COALESCE(MAX(n), 0) AS n FROM posts WHERE series = ?").get(slug) as { k: number; n: number };
    if (!last.k) throw new Error(`no series ${slug}`);
    this.checkPosts(posts);
    this.tx(() => this.insertPosts(slug, posts, last.n));
  }

  /** One frame of a post gives its place to another that no post holds; the post is a draft again, its day stays. */
  replaceFrame(slug: string, n: number, from: number, to: number): void {
    const r = this.open(slug, n), i = r.frames.indexOf(from);
    if (i < 0) throw new Refused(`post ${n} has no frame ${from}`);
    for (const p of this.db.prepare("SELECT series, n, frames FROM posts").all() as { series: string; n: number; frames: string }[])
      if (JSON.parse(p.frames).includes(to)) throw new Refused(`frame ${to} is already in ${p.series} ${p.n}`);
    if (!this.db.prepare("SELECT 1 FROM frames WHERE id = ? LIMIT 1").get(to)) throw new Error(`frame ${to} is in no selection`);
    r.frames[i] = to;
    this.tx(() => this.writeRow(slug, { ...r, state: "draft", rev: r.rev + 1 }));
  }

  private insertPosts(slug: string, posts: SeriesIn["posts"], after: number): void {
    const ins = this.db.prepare("INSERT INTO posts (series, n, rev, name, caption, place, tags, frames, state) VALUES (?, ?, 1, ?, ?, ?, ?, ?, 'draft')");
    posts.forEach((p, i) => ins.run(slug, after + i + 1, p.name, p.caption, p.place, JSON.stringify(p.tags), JSON.stringify(p.frames)));
  }

  /** Ten frames a post, every frame known here and in no other post (the posts of `except` are about to be replaced). */
  private checkPosts(posts: SeriesIn["posts"], except = ""): void {
    const seen = new Map<number, string>();
    for (const o of this.db.prepare("SELECT series, n, frames FROM posts WHERE series <> ?").all(except) as { series: string; n: number; frames: string }[])
      for (const id of JSON.parse(o.frames)) seen.set(id, `${o.series} ${o.n}`);
    posts.forEach((p, i) => {
      if (p.frames.length !== POST_FRAMES) throw new Error(`post ${i + 1}: ${p.frames.length} frames, a post has ${POST_FRAMES}`);
      for (const id of p.frames) {
        if (seen.has(id)) throw new Error(`post ${i + 1}: frame ${id} is already in ${seen.get(id)}`);
        if (!this.db.prepare("SELECT 1 FROM frames WHERE id = ? LIMIT 1").get(id)) throw new Error(`post ${i + 1}: frame ${id} is in no selection`);
        seen.set(id, `post ${i + 1}`);
      }
    });
  }

  allSeries(at: Date): Series[] {
    const frame = this.db.prepare(
      `SELECT f.id, f.file, f.captured, f.place, f.v, r.rv, e.state AS edit_state FROM frames f
       LEFT JOIN renders r ON r.id = f.id LEFT JOIN edits e ON e.id = f.id WHERE f.id = ? LIMIT 1`,
    );
    const taken = this.published().map((p) => p.date);
    const list = this.db.prepare("SELECT slug, title, idea, pool FROM series ORDER BY created, slug").all() as { slug: string; title: string; idea: string; pool: string }[];
    const rows = list.map((s) => (this.db.prepare("SELECT n FROM posts WHERE series = ? ORDER BY n").all(s.slug) as { n: number }[]).map((p) => this.postRow(s.slug, p.n)));
    // a post nobody dated gets a day of its own, over all series together
    const plan = planDates(rows.flat(), taken, at);
    let k = 0;
    return list.map((s, i) => ({
      ...s,
      pool: JSON.parse(s.pool),
      posts: rows[i].map((r): SeriesPost => ({
        n: r.n, rev: r.rev, name: r.name, caption: r.caption, place: r.place, tags: r.tags, state: r.state, date: r.date, time: r.time, dir: r.dir, permalink: r.permalink,
        off: r.off === 1,
        plan: plan[k++],
        frames: r.frames.map((id) => (frame.get(id) ?? { id, file: "", captured: "", place: "", v: "", rv: null, edit_state: null }) as unknown as PostFrame),
      })),
    }));
  }

  oneSeries(slug: string, at: Date): Series {
    const s = this.allSeries(at).find((x) => x.slug === slug);
    if (!s) throw Object.assign(new Error(`no series ${slug}`), { code: 404 });
    return s;
  }

  private touch(slug: string, now: string): void {
    this.db.prepare("UPDATE series SET touched = ? WHERE slug = ?").run(now, slug);
  }

  /** Texts, tags, the date or the order inside one post. Any real change takes an approval back. */
  changePost(slug: string, n: number, c: PostChange, now: string, by: "photographer" | "agent" = "photographer"): void {
    const r = this.open(slug, n);
    const was = JSON.stringify(r);
    for (const k of ["name", "caption", "place"] as const)
      if (c[k] !== undefined) {
        if (typeof c[k] !== "string" || c[k].length > 2200) throw new Error(`${k} is a text of at most 2200 characters`);
        r[k] = k === "caption" ? c[k] : c[k].replace(/\s+/g, " ");
      }
    if (c.tags !== undefined) {
      if (!Array.isArray(c.tags) || c.tags.some((t) => typeof t !== "string")) throw new Error("tags are a list of words");
      r.tags = [...new Set(c.tags.map(cleanTag).filter((t): t is string => t !== null))];
    }
    if (c.frames !== undefined) {
      const same = Array.isArray(c.frames) && [...c.frames].sort((a, b) => a - b).join() === [...r.frames].sort((a, b) => a - b).join();
      if (!same) throw new Refused("the frames of this post have changed meanwhile: look at it again");
      r.frames = c.frames;
    }
    if (c.date !== undefined) {
      if (c.date !== null && !isDate(c.date)) throw new Error("date is YYYY-MM-DD");
      r.date = c.date;
    }
    if (c.time !== undefined) {
      if (!isTime(c.time)) throw new Error("time is HH:MM in steps of ten minutes");
      r.time = c.time;
    }
    if (JSON.stringify(r) === was) return;
    r.state = "draft";
    r.rev++;
    this.tx(() => {
      this.writeRow(slug, r);
      if (by === "photographer") this.touch(slug, now);
    });
  }

  /** Two frames of the series trade places, across posts too, so every post keeps its ten. */
  swapFrames(slug: string, a: { n: number; id: number }, b: { n: number; id: number }, now: string): void {
    const pa = this.open(slug, a.n);
    const pb = a.n === b.n ? pa : this.open(slug, b.n);
    const i = pa.frames.indexOf(a.id), j = pb.frames.indexOf(b.id);
    if (i < 0 || j < 0) throw new Refused("the frames have moved meanwhile: look at the posts again");
    pa.frames[i] = b.id;
    pb.frames[j] = a.id;
    this.tx(() => {
      for (const p of new Set([pa, pb])) this.writeRow(slug, { ...p, state: "draft", rev: p.rev + 1 });
      this.touch(slug, now);
    });
  }

  /** The post at `from` goes to `to`. The day, the time and the folder stay with the place, the rest moves. */
  movePost(slug: string, from: number, to: number, now: string): void {
    const all = this.oneSeries(slug, new Date(now)).posts.map((p) => this.postRow(slug, p.n));
    if (![from, to].every((n) => all.some((p) => p.n === n))) throw new Error(`posts are 1 to ${all.length}`);
    if (from === to) return;
    const order = [...all];
    const [x] = order.splice(from - 1, 1);
    order.splice(to - 1, 0, x);
    this.tx(() => {
      all.forEach((slot, i) => {
        const p = order[i];
        if (p === slot) return;
        this.open(slug, slot.n);
        this.writeRow(slug, { ...p, n: slot.n, rev: slot.rev + 1, date: slot.date, time: slot.time, dir: slot.dir, state: "draft" });
      });
      this.touch(slug, now);
    });
  }

  /** The photographer's word: this revision, on this day at this time. */
  approve(slug: string, n: number, rev: number, date: string, at: Date, time?: string): void {
    const s = this.oneSeries(slug, at);
    const r = this.open(slug, n);
    const p = s.posts.find((x) => x.n === n)!;
    if (r.rev !== rev) throw new Refused("the post has changed meanwhile: look at it again");
    // a page left open since before the approval still shows the old day on its button
    if (r.state === "approved" && r.date !== date) throw new Refused(`post ${n} is already approved for ${r.date}: undo that first to change the day`);
    if (time !== undefined && time !== r.time) throw new Refused("the time has changed meanwhile: look at it again");
    const bad = problems(s.title, p);
    if (bad.length) throw new Refused(bad.join("; "));
    if (!isDate(date)) throw new Error("date is YYYY-MM-DD");
    if (date < firstDay(at, r.time)) throw new Refused(`${date} ${r.time} is over: choose another day or time`);
    this.tx(() => {
      this.writeRow(slug, { ...r, state: "approved", date });
      this.touch(slug, at.toISOString());
    });
  }

  unapprove(slug: string, n: number): void {
    const r = this.open(slug, n);
    if (r.state === "approved") this.writeRow(slug, { ...r, state: "draft", rev: r.rev + 1 });
  }

  /** The photographer asks to take a queued post off, or changes their mind before the agent did it. */
  askOff(slug: string, n: number, off: boolean): void {
    const r = this.postRow(slug, n);
    if (r.state !== "queued") throw new Refused(`post ${n} is not in the queue`);
    this.writeRow(slug, { ...r, off: off ? 1 : 0 });
  }

  /** What the agent did with a post: put the approved revision into the queue, took it off, or saw it published. */
  settle(slug: string, n: number, to: { state: "queued" | "draft" | "published"; rev?: number; dir?: string; permalink?: string | null }): void {
    const r = this.postRow(slug, n);
    if (to.state === "queued" && r.state !== "queued" && (r.state !== "approved" || r.rev !== to.rev)) throw new Refused(`post ${n} is not approved as it was read`);
    if (to.state !== "queued" && r.state !== "queued" && r.state !== to.state) throw new Refused(`post ${n} is ${r.state}`);
    this.writeRow(slug, { ...r, state: to.state, off: 0, rev: to.state === "draft" ? r.rev + 1 : r.rev, dir: to.dir ?? r.dir, permalink: to.permalink ?? r.permalink });
  }

  putPublished(list: Published[]): void {
    this.tx(() => {
      const ins = this.db.prepare("INSERT OR REPLACE INTO published (number, title, date, permalink) VALUES (?, ?, ?, ?)");
      for (const p of list) ins.run(p.number, p.title, p.date, p.permalink);
    });
  }

  private pageRows(): Page[] {
    return (this.db.prepare("SELECT slug, title, url, locked, date, photos FROM pages ORDER BY date DESC, slug").all() as any[]).map((p) => ({ ...p, locked: !!p.locked }));
  }
  /** A page keeps the day it first came out: a later push only changes the photos and the title. */
  putPage(p: Page): void {
    if (!this.db.prepare("SELECT 1 FROM selections WHERE slug = ?").get(p.slug)) throw new Refused(`no selection ${p.slug}`);
    this.db.prepare(`INSERT INTO pages (slug, title, url, locked, date, photos) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (slug) DO UPDATE SET title = excluded.title, url = excluded.url, locked = excluded.locked, photos = excluded.photos`).run(p.slug, p.title, p.url, p.locked ? 1 : 0, p.date, p.photos);
  }
  deletePage(slug: string): boolean {
    return Number(this.db.prepare("DELETE FROM pages WHERE slug = ?").run(slug).changes) > 0;
  }
  /** Newest first, each with five of its picked frames: the most starred ones. */
  pages(): PageOut[] {
    const q = this.db.prepare(`SELECT f.id, f.file, f.captured, f.place, f.v, r.rv, e.state AS edit_state FROM frames f JOIN flags g ON g.sel = f.sel AND g.id = f.id AND g.flag = 1
      LEFT JOIN decisions d ON d.id = f.id LEFT JOIN edits e ON e.id = f.id LEFT JOIN renders r ON r.id = f.id WHERE f.sel = ? ORDER BY COALESCE(d.stars, 0) DESC, f.pos LIMIT 5`);
    return this.pageRows().map((p) => ({ ...p, covers: q.all(p.slug) as unknown as PostFrame[] }));
  }

  /** Newest first. */
  published(): Published[] {
    return this.db.prepare("SELECT number, title, date, permalink FROM published ORDER BY date DESC, number DESC").all() as unknown as Published[];
  }

  // --- the queue of Threads and what goes to Pinterest ---

  threads(now: Date): ThreadPost[] {
    const rows = this.db.prepare("SELECT * FROM threads ORDER BY n").all() as any[];
    return planned(rows.map(({ at, ...r }) => ({ ...r, photos: JSON.parse(r.photos), stats: r.stats ? JSON.parse(r.stats) : null })), now.getTime());
  }

  private thread(n: number): ThreadPost {
    const r = this.db.prepare("SELECT * FROM threads WHERE n = ?").get(n) as any;
    if (!r) throw Object.assign(new Error(`no thread ${n}`), { code: 404 });
    return { ...r, photos: JSON.parse(r.photos) };
  }

  /** The agent's drafts take the place of its earlier drafts; what the photographer approved or what went out stays. */
  putThreads(list: ThreadIn[]): void {
    this.tx(() => {
      this.db.prepare("DELETE FROM threads WHERE state = 'draft'").run();
      const busy = new Map<string, number>();
      for (const r of this.db.prepare("SELECT n, photos FROM threads").all() as any[]) for (const f of JSON.parse(r.photos)) busy.set(f.key, r.n);
      let n = ((this.db.prepare("SELECT MAX(n) AS n FROM threads").get() as any).n ?? 0) as number;
      const ins = this.db.prepare("INSERT INTO threads (n, name, text, topic, photos, state) VALUES (?, ?, ?, ?, ?, 'draft')");
      for (const p of list) {
        for (const f of p.photos) {
          if (busy.has(f.key)) throw new Refused(`${f.key} is already in thread ${busy.get(f.key)}`);
          busy.set(f.key, n + 1);
        }
        ins.run(++n, p.name, p.text, p.topic, JSON.stringify(p.photos));
      }
    });
  }

  /** The photographer's words or a photo taken out; an approval is over with any change. */
  changeThread(n: number, c: { text?: string; topic?: string; drop?: string }): void {
    const p = this.thread(n);
    if (p.state === "publishing" || p.state === "published") throw new Refused(`thread ${n} is out already`);
    const next = checkThread({ ...p, text: c.text ?? p.text, topic: c.topic ?? p.topic, photos: c.drop ? p.photos.filter((f) => f.key !== c.drop) : p.photos });
    this.db.prepare("UPDATE threads SET text = ?, topic = ?, photos = ?, state = 'draft', rev = rev + 1, error = NULL, tries = 0 WHERE n = ?").run(next.text, next.topic, JSON.stringify(next.photos), n);
  }

  /** The word before the queue; `revs` names every post with the revision the photographer saw. */
  approveThreads(revs: { n: number; rev: number }[], yes: boolean): void {
    this.tx(() => {
      for (const { n, rev } of revs) {
        const p = this.thread(n);
        if (yes && p.rev !== rev) throw new Refused(`thread ${n} has changed since: look at it again`);
        if (yes ? p.state === "draft" || p.state === "failed" : p.state === "approved") this.db.prepare("UPDATE threads SET state = ?, error = NULL, tries = 0 WHERE n = ?").run(yes ? "approved" : "draft", n);
        else if (!yes) throw new Refused(`thread ${n} is ${p.state}`);
      }
    });
  }

  /** One approved post for the slot that is open now, taken for good: no slot and no post is given out twice. */
  claimThread(now: Date): ThreadPost | null {
    const slot = openSlot(now.getTime());
    return this.tx(() => {
      // a publisher that died half-way does not know whether the post is out: only a person can tell
      this.db.prepare("UPDATE threads SET state = 'failed', error = 'The publisher stopped half-way: look on Threads whether it is out' WHERE state = 'publishing' AND at < ?").run(new Date(now.getTime() - 30 * 60_000).toISOString());
      if (!slot || this.db.prepare("SELECT 1 FROM threads WHERE slot = ? AND state IN ('publishing', 'published', 'failed')").get(slot)) return null;
      const r = this.db.prepare("SELECT n FROM threads WHERE state = 'approved' ORDER BY n LIMIT 1").get() as { n: number } | undefined;
      if (!r) return null;
      this.db.prepare("UPDATE threads SET state = 'publishing', slot = ?, at = ?, tries = tries + 1 WHERE n = ?").run(slot, now.toISOString(), r.n);
      return this.thread(r.n);
    });
  }

  /** What the publisher tells: it is out, it is not and may be tried again (three times), it failed for good, or how it does. */
  settleThread(n: number, b: { state?: string; permalink?: string; error?: string; stats?: ThreadStats }): void {
    const p = this.thread(n);
    if (b.stats) return void this.db.prepare("UPDATE threads SET stats = ? WHERE n = ?").run(JSON.stringify(b.stats), n);
    if (p.state !== "publishing") throw new Refused(`thread ${n} is ${p.state}`);
    if (b.state === "published") this.db.prepare("UPDATE threads SET state = 'published', permalink = ?, error = NULL WHERE n = ?").run(b.permalink ?? null, n);
    else if (b.state === "again" && p.tries < 3) this.db.prepare("UPDATE threads SET state = 'approved', slot = NULL, error = ? WHERE n = ?").run(b.error ?? "", n);
    else this.db.prepare("UPDATE threads SET state = 'failed', error = ? WHERE n = ?").run(b.error ?? "", n);
  }

  putDoc(key: string, value: unknown, now: string): void {
    this.db.prepare("INSERT OR REPLACE INTO docs (key, json, at) VALUES (?, ?, ?)").run(key, JSON.stringify(value), now);
  }
  doc(key: string): any {
    const r = this.db.prepare("SELECT json FROM docs WHERE key = ?").get(key) as { json: string } | undefined;
    return r ? JSON.parse(r.json) : null;
  }

  /** The open page made again: a photo with a new render has a new file name there. */
  renameThreadPhotos(files: Record<string, string>): void {
    for (const r of this.db.prepare("SELECT n, photos FROM threads WHERE state <> 'publishing'").all() as any[]) {
      const photos = JSON.parse(r.photos) as ThreadPhoto[], next = photos.map((f) => ({ ...f, file: files[f.key] ?? f.file }));
      if (JSON.stringify(next) !== r.photos) this.db.prepare("UPDATE threads SET photos = ? WHERE n = ?").run(JSON.stringify(next), r.n);
    }
  }
}
