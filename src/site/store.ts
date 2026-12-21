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
           COALESCE(d.flag, 0) AS flag, COALESCE(d.stars, 0) AS stars, CASE WHEN d.source = 'site' THEN d.at END AS decided
         FROM frames f LEFT JOIN decisions d ON d.id = f.id WHERE f.sel = ? ORDER BY f.pos`,
      )
      .all(slug) as unknown as FrameOut[];
    return { summary, frames: rows };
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

  /** Decisions the photographer made on the site, for the agent's mirror on einstein. */
  decisions(): Decision[] {
    return this.db.prepare("SELECT id, flag, stars, at, source FROM decisions WHERE source = 'site' ORDER BY id").all() as unknown as Decision[];
  }
}
