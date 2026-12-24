// zerno site: the einstein side of the review site. `push` makes JPEG copies of
// a selection from the camera preview in each raw file (never the raw file
// itself), uploads the ones the site lacks and then the selection; `pull` brings
// the photographer's decisions back into a mirror file that `series` reads.
//
//   ~/.config/zerno/site.env   ZERNO_SITE_URL (the agent's address, tailnet only), ZERNO_SITE_TOKEN,
//                              ZERNO_SITE_PAGE (the photographer's address, for links; mode 600)
//   ~/.cache/zerno/site/       the copies, <id>-s.jpg and <id>-m.jpg
//   ~/.local/state/zerno/site-decisions.json   the mirror

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, extname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { readEnvFile, requireKeys } from "../config.ts";
import { catalogPath } from "../omaraw.ts";
import type { Published, Series } from "./compose.ts";
import type { Base } from "./edit.ts";
import { SLUG, type Decision, type EditRow, type FrameIn, type SelectionIn, type SeriesIn } from "./store.ts";

export const SIZES = { s: { edge: 400, quality: 75 }, m: { edge: 1600, quality: 80 } } as const;

export interface Request {
  slug: string;
  title: string;
  note?: string;
  /** "original" keeps the camera's format: no 4:5 crop to start with */
  format?: "original";
  frames: { id: number; note?: string; group?: number | null }[];
}

export interface SiteConfig {
  url: string;
  /** where the photographer opens the site; `url` when left out */
  page?: string;
  token: string;
}

export function siteConfig(env: NodeJS.ProcessEnv = process.env): SiteConfig {
  const file = env.ZERNO_SITE_CONFIG || join(homedir(), ".config/zerno/site.env");
  const e = readEnvFile(file);
  requireKeys(e, ["ZERNO_SITE_URL", "ZERNO_SITE_TOKEN"], file);
  const trim = (u: string) => u.replace(/\/+$/, "");
  return { url: trim(e.ZERNO_SITE_URL), page: trim(e.ZERNO_SITE_PAGE || e.ZERNO_SITE_URL), token: e.ZERNO_SITE_TOKEN };
}

/** The address of a page for the photographer, never the agent's own one. */
export const pageUrl = (cfg: SiteConfig, path = ""): string => (cfg.page ?? cfg.url) + path;

export const cacheDir = (env: NodeJS.ProcessEnv = process.env): string => env.ZERNO_SITE_CACHE || join(homedir(), ".cache/zerno/site");

export function mirrorPath(env: NodeJS.ProcessEnv = process.env): string {
  const base = env.ZERNO_STATE || join(env.XDG_STATE_HOME || join(homedir(), ".local/state"), "zerno");
  return join(base, "site-decisions.json");
}

export function checkRequest(x: any): Request {
  if (!x || typeof x !== "object") throw new Error("request: not an object");
  if (typeof x.slug !== "string" || !SLUG.test(x.slug)) throw new Error(`request: slug "${x.slug}": only a-z, 0-9 and hyphens`);
  if (typeof x.title !== "string" || !x.title.trim()) throw new Error("request: title is required");
  if (!Array.isArray(x.frames) || x.frames.length === 0) throw new Error("request: frames is a non-empty list");
  if (x.format !== undefined && x.format !== "original") throw new Error(`request: format is "original" or left out`);
  const seen = new Set<number>();
  for (const f of x.frames) {
    if (!Number.isInteger(f?.id)) throw new Error("request: every frame needs an integer id");
    if (seen.has(f.id)) throw new Error(`request: frame ${f.id} twice`);
    seen.add(f.id);
  }
  return x as Request;
}

export interface CatalogFrame {
  id: number;
  path: string;
  captured: string;
  rating: number;
  flag: number;
  places: string[];
}

/** Frames from the OmaRAW catalog, read-only; places are its keywords without the import ones. */
export function readCatalog(ids: number[], catalog: string = catalogPath()): Map<number, CatalogFrame> {
  const db = new DatabaseSync(`file:${catalog}?immutable=1`, { readOnly: true });
  try {
    const out = new Map<number, CatalogFrame>();
    const asset = db.prepare("SELECT id, path, captured_at AS captured, rating, flag FROM assets WHERE id = ?");
    const kw = db.prepare(
      `SELECT k.name FROM asset_keywords ak JOIN keywords k ON k.id = ak.keyword_id
       WHERE ak.asset_id = ? AND k.name NOT LIKE 'import-%' AND k.name NOT LIKE 'импорт-%' ORDER BY k.id`,
    );
    for (const id of ids) {
      const a = asset.get(id) as any;
      if (!a) continue;
      out.set(id, { id, path: a.path, captured: a.captured ?? "", rating: a.rating ?? 0, flag: a.flag ?? 0, places: (kw.all(id) as any[]).map((r) => r.name) });
    }
    return out;
  } finally {
    db.close();
  }
}

/** magick arguments that turn the camera preview upright: the preview itself carries no orientation. */
export function rotateArgs(orientation: number): string[] {
  return orientation === 6 ? ["-rotate", "90"] : orientation === 8 ? ["-rotate", "270"] : orientation === 3 ? ["-rotate", "180"] : [];
}

export interface Tools {
  exiftool: string;
  magick: string;
}

export function findTools(): Tools {
  const exiftool = existsSync("/usr/bin/vendor_perl/exiftool") ? "/usr/bin/vendor_perl/exiftool" : "exiftool";
  return { exiftool, magick: "magick" };
}

/** Make <id>-s.jpg and <id>-m.jpg in the cache unless they are there; returns size and version of the large one. */
export function makeCopies(f: CatalogFrame, dir: string, tools: Tools): { w: number; h: number; v: string } {
  mkdirSync(dir, { recursive: true });
  const m = join(dir, `${f.id}-m.jpg`);
  const s = join(dir, `${f.id}-s.jpg`);
  if (!existsSync(m) || !existsSync(s)) {
    if (!existsSync(f.path)) throw new Error(`frame ${f.id}: no file ${f.path}`);
    const ext = extname(f.path).toLowerCase();
    const src = join(dir, `${f.id}.src.jpg`);
    let rot: string[];
    if (ext === ".jpg" || ext === ".jpeg") {
      writeFileSync(src, readFileSync(f.path));
      rot = ["-auto-orient"];
    } else {
      let buf = execFileSync(tools.exiftool, ["-b", "-PreviewImage", f.path], { maxBuffer: 64 << 20 });
      if (buf.length < 1000) buf = execFileSync(tools.exiftool, ["-b", "-JpgFromRaw", f.path], { maxBuffer: 64 << 20 });
      if (buf.length < 1000) throw new Error(`frame ${f.id}: no preview in ${f.path}`);
      writeFileSync(src, buf);
      const o = Number(execFileSync(tools.exiftool, ["-s3", "-n", "-Orientation", f.path], { encoding: "utf8" }).trim() || 1);
      rot = rotateArgs(o);
    }
    try {
      for (const [file, size] of [[m, SIZES.m], [s, SIZES.s]] as const) {
        execFileSync(tools.magick, [src, ...rot, "-resize", `${size.edge}x${size.edge}>`, "-strip", "-sampling-factor", "4:2:0", "-interlace", "Plane", "-quality", String(size.quality), `${file}.tmp.jpg`]);
        renameSync(`${file}.tmp.jpg`, file);
      }
    } finally {
      rmSync(src, { force: true });
    }
  }
  const [w, h] = execFileSync(tools.magick, ["identify", "-format", "%w %h", m], { encoding: "utf8" }).trim().split(" ").map(Number);
  const v = createHash("sha1").update(readFileSync(m)).digest("hex").slice(0, 10);
  return { w, h, v };
}

export function buildSelection(req: Request, cat: Map<number, CatalogFrame>, copies: Map<number, { w: number; h: number; v: string; start?: Base; shot?: string | null }>): SelectionIn {
  const frames: FrameIn[] = req.frames.map((r) => {
    const c = cat.get(r.id)!;
    const k = copies.get(r.id)!;
    return {
      id: r.id,
      captured: c.captured,
      file: c.path.split("/").slice(-2).join("/"),
      place: c.places.join(", "),
      note: r.note ?? "",
      group: r.group ?? null,
      w: k.w,
      h: k.h,
      v: k.v,
      flag: (c.flag === 1 ? 1 : c.flag === -1 ? -1 : 0) as FrameIn["flag"],
      stars: Math.max(0, Math.min(5, c.rating)),
      ...(k.start ? { start: k.start } : {}),
      ...(k.shot !== undefined ? { shot: k.shot } : {}),
    };
  });
  return { slug: req.slug, title: req.title, note: req.note ?? "", ...(req.format ? { format: req.format } : {}), frames };
}

type Fetch = typeof fetch;

async function call(cfg: SiteConfig, method: string, path: string, body?: BodyInit, type?: string, f: Fetch = fetch): Promise<any> {
  const r = await f(cfg.url + path, { method, body, headers: { authorization: `Bearer ${cfg.token}`, ...(type ? { "content-type": type } : {}) } });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

export async function push(
  req: Request,
  cfg: SiteConfig,
  opts: { catalog?: string; dir?: string; tools?: Tools; out?: (s: string) => void; fetch?: Fetch; bases?: (frames: { id: number; path: string }[]) => Map<number, { w: number; h: number; v: string; start: Base; shot: string | null }> } = {},
): Promise<SelectionIn> {
  const out = opts.out ?? console.log;
  const dir = opts.dir ?? cacheDir();
  const tools = opts.tools ?? findTools();
  const cat = readCatalog(req.frames.map((f) => f.id), opts.catalog);
  const lost = req.frames.filter((f) => !cat.has(f.id)).map((f) => f.id);
  if (lost.length) throw new Error(`not in the catalog: ${lost.join(", ")}`);
  const copies = new Map<number, { w: number; h: number; v: string; start?: Base; shot?: string | null }>();
  let made = 0;
  if (opts.bases) {
    // OmaRAW's render of each frame's start: what the page develops the edit over
    for (const [id, b] of opts.bases(req.frames.map((f) => ({ id: f.id, path: cat.get(f.id)!.path })))) copies.set(id, b);
  } else
    for (const f of req.frames) {
      const had = existsSync(join(dir, `${f.id}-m.jpg`));
      copies.set(f.id, makeCopies(cat.get(f.id)!, dir, tools));
      if (!had && ++made % 25 === 0) out(`  copies: ${made} made`);
    }
  // name -> bytes on the site; a copy made again on einstein differs in size and goes up again
  const have: Record<string, number> = await call(cfg, "GET", "/api/agent/images", undefined, undefined, opts.fetch);
  let sent = 0;
  let bytes = 0;
  for (const f of req.frames)
    for (const size of ["s", "m"]) {
      const name = `${f.id}-${size}.jpg`;
      const buf = readFileSync(join(dir, name));
      if (have[name] === buf.length) continue;
      await call(cfg, "PUT", `/api/agent/img/${name}`, new Uint8Array(buf), "image/jpeg", opts.fetch);
      sent++;
      bytes += buf.length;
    }
  const sel = buildSelection(req, cat, copies);
  await call(cfg, "PUT", `/api/agent/selections/${req.slug}`, JSON.stringify(sel), "application/json", opts.fetch);
  out(`selection ${req.slug}: ${sel.frames.length} frames; copies made ${made}, uploaded ${sent} files (${(bytes / 1e6).toFixed(1)} MB)`);
  out(`  ${pageUrl(cfg, `/s/${req.slug}`)}`);
  return sel;
}

export interface Mirror {
  pulled_at: string;
  site: string;
  decisions: Decision[];
}

export async function pull(cfg: SiteConfig, opts: { path?: string; now?: Date; fetch?: Fetch } = {}): Promise<Mirror> {
  const decisions: Decision[] = await call(cfg, "GET", "/api/agent/decisions", undefined, undefined, opts.fetch);
  const mirror: Mirror = { pulled_at: (opts.now ?? new Date()).toISOString().replace(/\.\d{3}Z$/, "Z"), site: pageUrl(cfg), decisions };
  const path = opts.path ?? mirrorPath();
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(`${path}.tmp`, JSON.stringify(mirror, null, 2) + "\n");
  renameSync(`${path}.tmp`, path);
  return mirror;
}

export function readMirror(path: string = mirrorPath()): Mirror | null {
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as Mirror) : null;
}

/** Ids the photographer picked on the site, as of the last pull. */
export const sitePicks = (m: Mirror | null): number[] => (m ? m.decisions.filter((d) => d.flag === 1).map((d) => d.id) : []);

export async function pendingEdits(cfg: SiteConfig, f: Fetch = fetch): Promise<EditRow[]> {
  return call(cfg, "GET", "/api/agent/edits?state=pending", undefined, undefined, f);
}

/** The render of an edit to the site: 1600 px and 400 px copies like the camera ones, then the edit marked applied. */
export async function publishRender(cfg: SiteConfig, row: EditRow, exported: string, dir: string, tools: Tools, f: Fetch = fetch): Promise<string> {
  const names: [string, (typeof SIZES)[keyof typeof SIZES]][] = [[`${row.id}-r.jpg`, SIZES.m], [`${row.id}-rs.jpg`, SIZES.s]];
  for (const [name, size] of names) {
    const file = join(dir, name);
    execFileSync(tools.magick, [exported, "-resize", `${size.edge}x${size.edge}>`, "-strip", "-sampling-factor", "4:2:0", "-interlace", "Plane", "-quality", String(size.quality), `${file}.tmp.jpg`]);
    renameSync(`${file}.tmp.jpg`, file);
  }
  const rv = createHash("sha1").update(readFileSync(join(dir, `${row.id}-r.jpg`))).digest("hex").slice(0, 10);
  // the latest render under its plain name, and every render under its version for the history
  for (const [name] of names) {
    const bytes = new Uint8Array(readFileSync(join(dir, name)));
    await call(cfg, "PUT", `/api/agent/img/${name}`, bytes, "image/jpeg", f);
    await call(cfg, "PUT", `/api/agent/img/${name.replace(/\.jpg$/, `-${rv}.jpg`)}`, bytes, "image/jpeg", f);
  }
  await call(cfg, "POST", `/api/agent/edits/${row.id}/applied`, JSON.stringify({ at: row.at, rv, edit: row.edit }), "application/json", f);
  return rv;
}

export async function listSelections(cfg: SiteConfig, f: Fetch = fetch): Promise<any[]> {
  return call(cfg, "GET", "/api/selections", undefined, undefined, f);
}

export async function removeSelection(cfg: SiteConfig, slug: string, f: Fetch = fetch): Promise<void> {
  await call(cfg, "DELETE", `/api/agent/selections/${slug}`, undefined, undefined, f);
}

// --- series and their posts ---

export const allSeries = (cfg: SiteConfig, f: Fetch = fetch): Promise<{ series: Series[]; published: Published[] }> => call(cfg, "GET", "/api/series", undefined, undefined, f);

export const putSeries = (cfg: SiteConfig, s: SeriesIn, f: Fetch = fetch): Promise<Series> => call(cfg, "PUT", `/api/agent/series/${s.slug}`, JSON.stringify(s), "application/json", f);

/** New drafts at the end of a series that is there; its other posts are not touched. */
export const addPosts = (cfg: SiteConfig, slug: string, posts: SeriesIn["posts"], f: Fetch = fetch): Promise<Series> => call(cfg, "POST", `/api/agent/series/${slug}`, JSON.stringify({ posts }), "application/json", f);

/** Another frame in the place of one, when the photographer asked for it: the post waits for a new approval. */
export const replaceFrame = (cfg: SiteConfig, slug: string, n: number, from: number, to: number, f: Fetch = fetch): Promise<Series> =>
  call(cfg, "POST", `/api/agent/series/${slug}/${n}`, JSON.stringify({ from, to }), "application/json", f);

/** New texts or tags for one post; the frames, their order and the day are not the agent's to change. */
export const putTexts = (cfg: SiteConfig, slug: string, n: number, texts: { name?: string; caption?: string; place?: string; tags?: string[] }, f: Fetch = fetch): Promise<Series> =>
  call(cfg, "PUT", `/api/agent/series/${slug}/${n}`, JSON.stringify(texts), "application/json", f);

export const settlePost = async (cfg: SiteConfig, slug: string, n: number, to: object, f: Fetch = fetch): Promise<void> =>
  void (await call(cfg, "POST", `/api/agent/series/${slug}/${n}/settle`, JSON.stringify(to), "application/json", f));

/** The day it is in Bangkok, the photographer's clock. */
export const bangkokDay = (at = Date.now()): string => new Date(at + 7 * 3_600_000).toISOString().slice(0, 10);
/** Tells the site that a selection is out as a page of its own. */
export const putPage = (cfg: SiteConfig, slug: string, p: { title: string; url: string; locked: boolean; date: string; photos: number }, f: Fetch = fetch): Promise<unknown> => call(cfg, "PUT", `/api/agent/pages/${slug}`, JSON.stringify(p), "application/json", f);
export const removePage = (cfg: SiteConfig, slug: string, f: Fetch = fetch): Promise<unknown> => call(cfg, "DELETE", `/api/agent/pages/${slug}`, undefined, undefined, f);

export async function pushPublished(cfg: SiteConfig, list: Published[], covers: string[], f: Fetch = fetch): Promise<void> {
  const have: Record<string, number> = await call(cfg, "GET", "/api/agent/images", undefined, undefined, f);
  for (const file of covers) {
    const buf = readFileSync(file);
    const name = basename(file);
    if (have[name] !== buf.length) await call(cfg, "PUT", `/api/agent/img/${name}`, new Uint8Array(buf), "image/jpeg", f);
  }
  await call(cfg, "PUT", "/api/agent/published", JSON.stringify(list), "application/json", f);
}
