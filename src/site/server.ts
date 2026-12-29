// The review site: the built Svelte page (site/) for the phone and the laptop,
// the photographer's decisions and edits, and the JPEG copies of the selections the agent pushed. Runs on
// fermi behind Traefik, open to the internet since 2026-12-24: without a login (auth.ts) it gives
// away the page's own code and nothing else. The agent and the bot come by a name of their own that
// is tailnet only (ZERNO_AGENT_HOST), each with its token. The photographer composes the posts of a series here too (compose.ts). No dependencies beyond node itself.
//
//   ZERNO_SITE_DATA   folder of site.db and img/ (default ./site-data)
//   ZERNO_SITE_STATIC folder of the built page (default dist/ next to this file, else site/dist)
//   ZERNO_SITE_TOKEN  bearer token of the agent's writes (required)
//   ZERNO_TRACK_TOKEN password of the phone's OwnTracks for POST /api/track (no track without it)
//   ZERNO_AGENT_HOST  the only host name that answers /api/agent and /api/bot
//   PORT              default 8080

import { copyFileSync, createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { KeyObject } from "node:crypto";
import { createHash, timingSafeEqual } from "node:crypto";
import { Auth, botKey, threadsKey } from "./auth.ts";
import { isDate, type Published } from "./compose.ts";
import { SLUG, Store, trackPoints, type SelectionIn, type SeriesIn } from "./store.ts";
import { checkThread } from "./threads.ts";

// <id>-<copy>[-<version>].jpg of a frame, p<NNN>-s.jpg the cover of a published post
export const IMAGE = /^(?:(\d+)-(s|m|r|rs)(?:-([A-Za-z0-9]+))?|p\d{3}-s)\.jpg$/;
const MAX_JSON = 8 << 20;
const MAX_IMAGE = 16 << 20;

export interface SiteOptions {
  data: string;
  token: string;
  /** password of the phone's OwnTracks (HTTP Basic, any user name); without it the track is off */
  trackToken?: string;
  now?: () => Date;
  /** folder of the built page (index.html, assets/) */
  static?: string;
  /** who may log in; <data>/auth.json when left out */
  auth?: string;
  agentHost?: string;
  /** Telegram's public key, another one in the tests */
  telegram?: KeyObject;
}

const digest = (s: string) => createHash("sha256").update(s).digest();
const equal = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

const HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-robots-tag": "noindex, nofollow, noarchive",
  "strict-transport-security": "max-age=31536000",
  "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://helios-m42.x9b.dev; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
};

const HERE = dirname(fileURLToPath(import.meta.url));

/** The built page: dist/ next to the server on fermi, site/dist in the repository. */
export function staticDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env.ZERNO_SITE_STATIC) return env.ZERNO_SITE_STATIC;
  const near = join(HERE, "dist");
  return existsSync(near) ? near : join(HERE, "../../site/dist");
}

const TYPES: Record<string, string> = { ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json", ".json": "application/json; charset=utf-8", ".woff2": "font/woff2", ".html": "text/html; charset=utf-8" };

function send(res: ServerResponse, code: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(text);
}

async function body(req: IncomingMessage, max: number): Promise<Buffer> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > max) throw Object.assign(new Error("body too large"), { code: 413 });
    parts.push(chunk as Buffer);
  }
  return Buffer.concat(parts);
}

async function json(req: IncomingMessage, max = MAX_JSON): Promise<any> {
  try {
    return JSON.parse((await body(req, max)).toString("utf8"));
  } catch (e) {
    if ((e as any).code === 413) throw e;
    throw Object.assign(new Error("body is not JSON"), { code: 400 });
  }
}

export function checkSelection(x: any): SelectionIn {
  const bad = (what: string) => Object.assign(new Error(`selection: ${what}`), { code: 400 });
  if (!x || typeof x !== "object") throw bad("not an object");
  if (typeof x.slug !== "string" || !SLUG.test(x.slug)) throw bad("slug");
  if (typeof x.title !== "string" || !x.title) throw bad("title");
  if (!Array.isArray(x.frames)) throw bad("frames");
  if (x.format != null && x.format !== "original") throw bad("format");
  for (const f of x.frames) {
    if (!Number.isInteger(f?.id)) throw bad("frame id");
    for (const k of ["captured", "file", "place", "note", "v"]) if (typeof f[k] !== "string") throw bad(`frame ${f.id} ${k}`);
    for (const k of ["w", "h", "stars"]) if (!Number.isInteger(f[k])) throw bad(`frame ${f.id} ${k}`);
    if (![-1, 0, 1].includes(f.flag)) throw bad(`frame ${f.id} flag`);
    if (f.group !== null && !Number.isInteger(f.group)) throw bad(`frame ${f.id} group`);
    if (f.start != null && !["temp", "tint", "contrast", "chroma", "vibrance"].every((k) => typeof f.start[k] === "number")) throw bad(`frame ${f.id} start`);
    if (f.shot != null && typeof f.shot !== "string") throw bad(`frame ${f.id} shot`);
  }
  return { slug: x.slug, title: x.title, note: typeof x.note === "string" ? x.note : "", ...(x.format ? { format: x.format } : {}), frames: x.frames };
}

export function checkSeries(x: any): SeriesIn {
  const bad = (what: string) => Object.assign(new Error(`series: ${what}`), { code: 400 });
  const words = (v: unknown) => Array.isArray(v) && v.every((t) => typeof t === "string");
  if (typeof x?.slug !== "string" || !SLUG.test(x.slug)) throw bad("slug");
  if (typeof x.title !== "string" || !x.title.trim()) throw bad("title");
  if (!words(x.pool)) throw bad("pool is a list of hashtags");
  if (!Array.isArray(x.posts) || !x.posts.length) throw bad("posts");
  x.posts.forEach((p: any, i: number) => {
    for (const k of ["name", "caption", "place"]) if (typeof p?.[k] !== "string") throw bad(`post ${i + 1} ${k}`);
    if (!words(p.tags)) throw bad(`post ${i + 1} tags`);
    if (!Array.isArray(p.frames) || !p.frames.every(Number.isInteger)) throw bad(`post ${i + 1} frames are catalog ids`);
  });
  return { slug: x.slug, title: x.title.trim(), idea: typeof x.idea === "string" ? x.idea : "", pool: x.pool, posts: x.posts };
}

export function createSite(opts: SiteOptions): { server: Server; store: Store } {
  if (!opts.token) throw new Error("ZERNO_SITE_TOKEN is required");
  const imgDir = join(opts.data, "img");
  mkdirSync(imgDir, { recursive: true });
  const store = new Store(join(opts.data, "site.db"));
  // renders made before versions were kept become the first version of their frame
  for (const { id, rv } of store.adoptRenders())
    for (const k of ["r", "rs"]) {
      const from = join(imgDir, `${id}-${k}.jpg`), to = join(imgDir, `${id}-${k}-${rv}.jpg`);
      if (existsSync(from) && !existsSync(to) && /^[A-Za-z0-9]+$/.test(rv)) copyFileSync(from, to);
    }
  const clock = opts.now ?? (() => new Date());
  const now = () => clock().toISOString().replace(/\.\d{3}Z$/, "Z");
  const dist = opts.static ?? staticDir();

  const auth = new Auth(opts.auth ?? join(opts.data, "auth.json"), opts.token, () => clock().getTime(), opts.telegram);
  const agent = (req: IncomingMessage) => equal(req.headers.authorization ?? "", `Bearer ${opts.token}`);
  const bot = (req: IncomingMessage) => equal(req.headers.authorization ?? "", `Bearer ${botKey(opts.token)}`);
  const hostOf = (req: IncomingMessage) => (req.headers.host ?? "").toLowerCase();
  // Traefik writes the address it saw into X-Real-Ip itself
  const ipOf = (req: IncomingMessage) => String(req.headers["x-real-ip"] ?? req.socket.remoteAddress ?? "");

  /** The queue of Threads for the agent, which writes the drafts, and for the publisher, which takes a post and settles it. */
  async function threadsAgent(at: RegExpMatchArray, m: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      if (m === "GET" && !at[1]) return send(res, 200, { posts: store.threads(clock()) });
      const b = await json(req);
      if (m === "PUT" && !at[1] && Array.isArray(b)) store.putThreads(b.map(checkThread));
      else if (m === "POST" && at[1] === "claim") return send(res, 200, { post: store.claimThread(clock()) });
      else if (m === "POST" && at[2]) store.settleThread(Number(at[2]), b ?? {});
      else return send(res, 400, { error: "nothing to do" });
      return send(res, 200, { posts: store.threads(clock()) });
    } catch (e) {
      return send(res, (e as any).code ?? 400, { error: (e as Error).message });
    }
  }

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://site");
    const path = url.pathname;
    const m = req.method ?? "GET";
    for (const [k, v] of Object.entries(HEADERS)) res.setHeader(k, v);
    const inner = !opts.agentHost || hostOf(req) === opts.agentHost;
    if (!inner && /^\/api\/(agent|bot)(\/|$)/.test(path)) return send(res, 404, { error: "not found" });

    // --- the way in ---
    if (m === "GET" && path === "/healthz") return send(res, 200, { ok: true });
    // a write made by another site in the photographer's browser is refused
    if (m !== "GET" && m !== "HEAD" && req.headers.origin && !agent(req)) {
      let from = "";
      try {
        from = new URL(req.headers.origin).host;
      } catch {}
      if (from !== hostOf(req)) return send(res, 403, { error: "another site" });
    }
    if (m === "POST" && path === "/api/login/telegram") {
      const b = await json(req, 16 << 10);
      if (typeof b?.data !== "string" || !auth.launched(b.data)) return send(res, 401, { error: "not the owner" });
      res.setHeader("set-cookie", auth.cookie());
      return send(res, 200, { ok: true });
    }
    if (m === "POST" && path === "/api/login/start") {
      const a = auth.start(String(req.headers["user-agent"] ?? ""), ipOf(req));
      return a ? send(res, 200, a) : send(res, 429, { error: "too many logins wait, try in five minutes" });
    }
    if (m === "POST" && path === "/api/login/poll") {
      const state = auth.poll((await json(req, 1 << 10))?.id);
      if (state === "yes") res.setHeader("set-cookie", auth.cookie());
      return send(res, 200, { state });
    }
    if (m === "POST" && path === "/api/logout") {
      res.setHeader("set-cookie", Auth.gone);
      return send(res, 200, { ok: true });
    }
    if (path.startsWith("/api/bot/")) {
      if (!bot(req)) return send(res, 401, { error: "bot token required" });
      const q = path.match(/^\/api\/bot\/login\/([0-9a-f]{32})$/);
      if (m === "GET" && q) {
        const x = auth.question(q[1]);
        return x ? send(res, 200, x) : send(res, 404, { error: "no such login" });
      }
      if (m === "POST" && q) return send(res, 200, { ok: auth.answer(q[1], (await json(req, 1 << 10))?.number) });
      if (m === "GET" && path === "/api/bot/logins") return send(res, 200, auth.waiting());
      if (m === "POST" && path === "/api/bot/logout") return auth.endAll(), send(res, 200, { ok: true });
      return send(res, 404, { error: "not found" });
    }
    if (equal(req.headers.authorization ?? "", `Bearer ${threadsKey(opts.token)}`)) {
      const own = path.match(/^\/api\/agent\/threads(?:\/(claim|(\d+)\/settle))?$/);
      if (!own || m !== (own[1] ? "POST" : "GET")) return send(res, 403, { error: "not for this key" });
      return threadsAgent(own, m, req, res);
    }
    // open without a login: the page's own code, which holds nothing of the photographer's, and the
    // phone's track with a password of its own
    const page = m === "GET" && (path === "/" || /^\/(s|albums|queue|agent|library)(\/|$)/.test(path) || /^\/assets\/[A-Za-z0-9._-]+$/.test(path) || /^\/[A-Za-z0-9._-]+\.(?:webmanifest|js|png|svg|ico)$/.test(path));
    const track = m === "POST" && path === "/api/track";
    if (!page && !track && !agent(req) && !auth.known(req.headers.cookie)) return send(res, 401, { error: "log in first" });
    if (m === "GET" && path === "/api/me") return send(res, 200, { ok: true });

    // the page's own files at the root: the manifest, the service worker, icons, film tables
    if (m === "GET" && /^\/(?:[A-Za-z0-9_-]+\/)?[A-Za-z0-9._-]+\.(?:webmanifest|js|png|svg|ico|json)$/.test(path) && !path.startsWith("/api/") && !path.startsWith("/assets/")) {
      const file = join(dist, path);
      const type = TYPES[extname(file)];
      if (type && existsSync(file)) {
        res.writeHead(200, { "content-type": type, "cache-control": path === "/sw.js" || path.endsWith(".webmanifest") ? "no-cache" : "public, max-age=86400" });
        createReadStream(file).pipe(res);
        return;
      }
    }
    if (m === "GET" && (path === "/" || /^\/(s|albums|queue|agent|library)(\/|$)/.test(path))) {
      const index = join(dist, "index.html");
      if (!existsSync(index)) return send(res, 503, { error: "the page is not built: pnpm site:build" });
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(readFileSync(index));
      return;
    }
    if (m === "GET" && /^\/assets\/[A-Za-z0-9._-]+$/.test(path)) {
      const file = join(dist, path);
      const type = TYPES[extname(file)];
      if (!type || !existsSync(file)) return send(res, 404, { error: "no such file" });
      res.writeHead(200, { "content-type": type, "cache-control": "public, max-age=31536000, immutable" });
      createReadStream(file).pipe(res);
      return;
    }
    if (m === "GET" && path.startsWith("/img/")) {
      const name = path.slice(5);
      const file = join(imgDir, name);
      if (!IMAGE.test(name) || !existsSync(file)) return send(res, 404, { error: "no such image" });
      res.writeHead(200, { "content-type": "image/jpeg", "content-length": statSync(file).size, "cache-control": "private, max-age=31536000, immutable" });
      createReadStream(file).pipe(res);
      return;
    }

    if (m === "GET" && path === "/api/selections") return send(res, 200, store.selections());
    const sel = path.match(/^\/api\/selections\/([a-z0-9-]+)$/);
    if (m === "GET" && sel) {
      const s = store.selection(sel[1]);
      return s ? send(res, 200, s) : send(res, 404, { error: "no such selection" });
    }
    const fin = path.match(/^\/api\/selections\/([a-z0-9-]+)\/done$/);
    if (m === "POST" && fin) {
      const b = await json(req);
      if (typeof b?.done !== "boolean") return send(res, 400, { error: "done is true or false" });
      try {
        return send(res, 200, store.finish(fin[1], b.done, now()));
      } catch (e) {
        return send(res, 404, { error: (e as Error).message });
      }
    }
    if (m === "POST" && path === "/api/decision") {
      const b = await json(req);
      if (!Number.isInteger(b?.id)) return send(res, 400, { error: "id" });
      try {
        return send(res, 200, store.decide(b.id, { flag: b.flag, stars: b.stars }, now(), typeof b.sel === "string" ? b.sel : undefined));
      } catch (e) {
        return send(res, 400, { error: (e as Error).message });
      }
    }

    // the phone's track: OwnTracks in HTTP mode, Basic auth with the track password
    if (m === "POST" && path === "/api/track") {
      const basic = (req.headers.authorization ?? "").match(/^Basic (.+)$/);
      const pass = basic ? Buffer.from(basic[1], "base64").toString("utf8").split(":").slice(1).join(":") : "";
      if (!opts.trackToken || !equal(pass, opts.trackToken)) return send(res, 401, { error: "track password required" });
      const raw = (await body(req, MAX_JSON)).toString("utf8").trim();
      if (raw) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(raw);
        } catch {
          return send(res, 400, { error: "body is not JSON" });
        }
        for (const p of trackPoints(parsed)) store.addPoint(p, now());
      }
      return send(res, 200, []);
    }

    if (m === "GET" && path === "/api/agent-status") return send(res, 200, store.agentStatus());
    const hi = path.match(/^\/api\/history\/(\d+)$/);
    if (m === "GET" && hi) return send(res, 200, store.history(Number(hi[1])));

    // the body is the edit, or {edit, label} with what the step did
    const ed = path.match(/^\/api\/edit\/(\d+)$/);
    if (m === "PUT" && ed) {
      try {
        const b = await json(req);
        const wrapped = b && typeof b === "object" && "edit" in b;
        return send(res, 200, store.saveEdit(Number(ed[1]), wrapped ? b.edit : b, now(), wrapped ? b.label : undefined));
      } catch (e) {
        if ((e as any).code) throw e;
        return send(res, 400, { error: (e as Error).message });
      }
    }

    // series and their posts; every write answers with the series as it is now
    if (m === "GET" && path === "/api/series") return send(res, 200, { series: store.allSeries(clock()), published: store.published(), pages: store.pages() });
    const se = path.match(/^\/api\/series\/([a-z0-9-]+)\/(?:(swap|move)|(\d+)(?:\/(approve|unapprove|off|on))?)$/);
    if (se && (m === "PUT" || m === "POST")) {
      const [, slug, act, num, step] = se;
      const n = Number(num);
      const b = await json(req);
      try {
        if (act === "swap" && m === "POST") store.swapFrames(slug, b.a, b.b, now());
        else if (act === "move" && m === "POST") store.movePost(slug, b.from, b.to, now());
        else if (step === "approve" && m === "POST") store.approve(slug, n, b.rev, b.date, clock(), b.time);
        else if (step === "unapprove" && m === "POST") store.unapprove(slug, n);
        else if ((step === "off" || step === "on") && m === "POST") store.askOff(slug, n, step === "off");
        else if (num && !step && m === "PUT") store.changePost(slug, n, b ?? {}, now());
        else return send(res, 405, { error: "method" });
        return send(res, 200, store.oneSeries(slug, clock()));
      } catch (e) {
        return send(res, (e as any).code ?? 400, { error: (e as Error).message });
      }
    }

    // the queues of the other networks
    if (m === "GET" && path === "/api/threads") return send(res, 200, { posts: store.threads(clock()) });
    if (m === "GET" && path === "/api/pins") return send(res, 200, store.doc("pins") ?? { boards: [] });
    const th = path.match(/^\/api\/threads\/(?:(approve|unapprove)|(\d+))$/);
    if (th && (m === "POST" || m === "PUT")) {
      const b = await json(req);
      try {
        if (th[1] && m === "POST" && Array.isArray(b?.posts) && b.posts.every((p: any) => Number.isInteger(p?.n) && Number.isInteger(p.rev))) store.approveThreads(b.posts, th[1] === "approve");
        else if (th[2] && m === "PUT" && b && ["text", "topic", "drop"].every((k) => b[k] === undefined || typeof b[k] === "string")) store.changeThread(Number(th[2]), b);
        else return send(res, 400, { error: "nothing to do" });
        return send(res, 200, { posts: store.threads(clock()) });
      } catch (e) {
        return send(res, (e as any).code ?? 400, { error: (e as Error).message });
      }
    }

    if (path.startsWith("/api/agent/")) {
      if (!agent(req)) return send(res, 401, { error: "agent token required" });
      const at = path.match(/^\/api\/agent\/threads(?:\/(claim|(\d+)\/settle))?$/);
      if (at) return threadsAgent(at, m, req, res);
      if (m === "PUT" && path === "/api/agent/open") {
        const b = await json(req);
        if (!b?.files || typeof b.files !== "object" || (b.pins && !Array.isArray(b.pins.boards))) return send(res, 400, { error: "open: {files, pins}" });
        store.renameThreadPhotos(b.files);
        if (b.pins) store.putDoc("pins", b.pins, now());
        return send(res, 200, { ok: true });
      }
      const as = path.match(/^\/api\/agent\/series\/([a-z0-9-]+)(?:\/(\d+)(\/settle)?)?$/);
      if (as && (m === "PUT" || m === "POST")) {
        const b = await json(req);
        const n = Number(as[2]);
        try {
          if (m === "PUT" && !as[2]) {
            const s = checkSeries(b);
            if (s.slug !== as[1]) return send(res, 400, { error: "slug in the path and in the body differ" });
            store.putSeries(s, now());
          } else if (m === "POST" && !as[2]) {
            const s = checkSeries({ ...b, slug: as[1], title: "-", pool: [] });
            store.addPosts(s.slug, s.posts);
          } else if (m === "POST" && as[2] && !as[3] && Number.isInteger(b?.from) && Number.isInteger(b?.to)) {
            store.replaceFrame(as[1], n, b.from, b.to);
          } else if (m === "PUT" && !as[3]) {
            // the order and the day are the photographer's: the agent rewrites texts and tags only
            store.changePost(as[1], n, { name: b.name, caption: b.caption, place: b.place, tags: b.tags }, now(), "agent");
          } else if (m === "POST" && as[3] && ["queued", "draft", "published"].includes(b?.state)) store.settle(as[1], n, b);
          else return send(res, 400, { error: "nothing to do" });
          return send(res, 200, store.oneSeries(as[1], clock()));
        } catch (e) {
          return send(res, (e as any).code ?? 400, { error: (e as Error).message });
        }
      }
      if (m === "PUT" && path === "/api/agent/published") {
        const b = await json(req);
        const ok = Array.isArray(b) && b.every((p: any) => /^\d{3}$/.test(p?.number) && typeof p.title === "string" && isDate(p.date) && (p.permalink === null || typeof p.permalink === "string"));
        if (!ok) return send(res, 400, { error: "published: [{number, title, date, permalink}]" });
        store.putPublished(b as Published[]);
        return send(res, 200, { ok: true });
      }
      const pg = path.match(/^\/api\/agent\/pages\/([a-z0-9][a-z0-9-]*)$/);
      if (pg && m === "DELETE") return send(res, store.deletePage(pg[1]) ? 200 : 404, { ok: true });
      if (pg && m === "PUT") {
        const b = await json(req);
        if (typeof b?.title !== "string" || !/^https:\/\/[a-z0-9.-]+\/[a-z0-9-]+$/.test(b.url) || typeof b.locked !== "boolean" || !isDate(b.date) || !Number.isInteger(b.photos))
          return send(res, 400, { error: "page: {title, url, locked, date, photos}" });
        try {
          store.putPage({ slug: pg[1], title: b.title, url: b.url, locked: b.locked, date: b.date, photos: b.photos });
        } catch (e) {
          return send(res, (e as any).code ?? 400, { error: (e as Error).message });
        }
        return send(res, 200, { ok: true });
      }
      if (m === "GET" && path === "/api/agent/images")
        return send(res, 200, Object.fromEntries(readdirSync(imgDir).filter((n) => IMAGE.test(n)).map((n) => [n, statSync(join(imgDir, n)).size])));
      if (m === "GET" && path === "/api/agent/decisions") return send(res, 200, store.decisions());
      if (m === "GET" && path === "/api/agent/track") {
        const from = Number(url.searchParams.get("from") ?? 0), to = Number(url.searchParams.get("to") ?? 4e9);
        return send(res, 200, store.track(from, to));
      }
      if (m === "GET" && path === "/api/agent/edits") {
        const st = url.searchParams.get("state");
        return send(res, 200, store.edits(st === "pending" || st === "applied" ? st : undefined));
      }
      const ap = path.match(/^\/api\/agent\/edits\/(\d+)\/applied$/);
      if (m === "POST" && ap) {
        const b = await json(req);
        if (typeof b?.at !== "string" || typeof b?.rv !== "string") return send(res, 400, { error: "at and rv are required" });
        const id = Number(ap[1]);
        for (const n of [`${id}-r.jpg`, `${id}-rs.jpg`, `${id}-r-${b.rv}.jpg`, `${id}-rs-${b.rv}.jpg`]) if (!existsSync(join(imgDir, n))) return send(res, 409, { error: `upload ${n} first` });
        return send(res, 200, { applied: store.markApplied(id, b.at, b.rv, now(), b.edit) });
      }
      const img = path.match(/^\/api\/agent\/img\/(.+)$/);
      if (m === "PUT" && img) {
        if (!IMAGE.test(img[1])) return send(res, 400, { error: "image name is <id>-<s|m|r|rs>[-<version>].jpg" });
        const buf = await body(req, MAX_IMAGE);
        if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return send(res, 400, { error: "not a JPEG" });
        const file = join(imgDir, img[1]);
        writeFileSync(`${file}.tmp`, buf);
        renameSync(`${file}.tmp`, file);
        return send(res, 200, { ok: true, bytes: buf.length });
      }
      const put = path.match(/^\/api\/agent\/selections\/([a-z0-9-]+)$/);
      if (m === "PUT" && put) {
        const s = checkSelection(await json(req));
        if (s.slug !== put[1]) return send(res, 400, { error: "slug in the path and in the body differ" });
        const missing = s.frames.filter((f) => !existsSync(join(imgDir, `${f.id}-s.jpg`)) || !existsSync(join(imgDir, `${f.id}-m.jpg`)));
        if (missing.length) return send(res, 409, { error: `images missing for ${missing.length} frames`, ids: missing.map((f) => f.id) });
        store.putSelection(s, now());
        return send(res, 200, { ok: true, frames: s.frames.length });
      }
      if (m === "DELETE" && put) return send(res, store.deleteSelection(put[1]) ? 200 : 404, {});
    }
    send(res, 404, { error: "not found" });
  }

  const server = createServer((req, res) => {
    route(req, res).catch((e) => {
      const code = (e as any).code;
      if (res.headersSent) return res.destroy();
      send(res, typeof code === "number" ? code : 500, { error: typeof code === "number" ? (e as Error).message : "the site failed" });
      if (typeof code !== "number") console.error((e as Error).message);
    });
  });
  return { server, store };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const data = process.env.ZERNO_SITE_DATA ?? "site-data";
  const { server } = createSite({ data, token: process.env.ZERNO_SITE_TOKEN ?? "", trackToken: process.env.ZERNO_TRACK_TOKEN || undefined, agentHost: process.env.ZERNO_AGENT_HOST || undefined });
  const port = Number(process.env.PORT ?? 8080);
  server.listen(port, () => console.log(`zerno site on :${port}, data ${data}`));
  for (const sig of ["SIGTERM", "SIGINT"] as const) process.on(sig, () => server.close(() => process.exit(0)));
}
