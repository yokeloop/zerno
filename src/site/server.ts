// The review site: the built Svelte page (site/) for the phone and the laptop,
// the photographer's decisions and edits, and the JPEG copies of the selections the agent pushed. Runs on
// fermi behind Traefik with the tailnet-only middleware; the agent's writes also
// need ZERNO_SITE_TOKEN. The photographer composes the posts of a series here too (compose.ts). No dependencies beyond node itself.
//
//   ZERNO_SITE_DATA   folder of site.db and img/ (default ./site-data)
//   ZERNO_SITE_STATIC folder of the built page (default dist/ next to this file, else site/dist)
//   ZERNO_SITE_TOKEN  bearer token of the agent's writes (required)
//   ZERNO_TRACK_TOKEN password of the phone's OwnTracks for POST /api/track (no track without it)
//   PORT              default 8080

import { copyFileSync, createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDate, type Published } from "./compose.ts";
import { SLUG, Store, trackPoints, type SelectionIn, type SeriesIn } from "./store.ts";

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
}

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

async function json(req: IncomingMessage): Promise<any> {
  try {
    return JSON.parse((await body(req, MAX_JSON)).toString("utf8"));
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

  const agent = (req: IncomingMessage) => req.headers.authorization === `Bearer ${opts.token}`;

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://site");
    const path = url.pathname;
    const m = req.method ?? "GET";

    // the page's own files at the root: the manifest, the service worker, icons, film tables
    if (m === "GET" && /^\/(?:[A-Za-z0-9_-]+\/)?[A-Za-z0-9._-]+\.(?:webmanifest|js|png|svg|ico|json)$/.test(path) && !path.startsWith("/api/") && !path.startsWith("/assets/")) {
      const file = join(dist, path);
      const type = TYPES[extname(file)];
      if (type && existsSync(file)) {
        res.writeHead(200, { "content-type": type, "cache-control": path === "/sw.js" || path === "/manifest.webmanifest" ? "no-cache" : "public, max-age=86400" });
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
    if (m === "GET" && path === "/healthz") return send(res, 200, { ok: true });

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
      if (!opts.trackToken || pass !== opts.trackToken) return send(res, 401, { error: "track password required" });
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
    if (m === "GET" && path === "/api/series") return send(res, 200, { series: store.allSeries(clock()), published: store.published() });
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

    if (path.startsWith("/api/agent/")) {
      if (!agent(req)) return send(res, 401, { error: "agent token required" });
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
      send(res, typeof code === "number" ? code : 500, { error: (e as Error).message });
    });
  });
  return { server, store };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const data = process.env.ZERNO_SITE_DATA ?? "site-data";
  const { server } = createSite({ data, token: process.env.ZERNO_SITE_TOKEN ?? "", trackToken: process.env.ZERNO_TRACK_TOKEN || undefined });
  const port = Number(process.env.PORT ?? 8080);
  server.listen(port, () => console.log(`zerno site on :${port}, data ${data}`));
  for (const sig of ["SIGTERM", "SIGINT"] as const) process.on(sig, () => server.close(() => process.exit(0)));
}
