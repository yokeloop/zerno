// The review site: a page for the phone and the laptop, the photographer's
// decisions, and the JPEG copies of the selections the agent pushed. Runs on
// fermi behind Traefik with the tailnet-only middleware; the agent's writes also
// need ZERNO_SITE_TOKEN. No dependencies beyond node itself.
//
//   ZERNO_SITE_DATA   folder of site.db and img/ (default ./site-data)
//   ZERNO_SITE_TOKEN  bearer token of the agent's writes (required)
//   PORT              default 8080

import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SLUG, Store, type SelectionIn } from "./store.ts";

export const IMAGE = /^(\d+)-(s|m)\.jpg$/;
const MAX_JSON = 8 << 20;
const MAX_IMAGE = 16 << 20;

export interface SiteOptions {
  data: string;
  token: string;
  now?: () => Date;
}

const page = (): string => readFileSync(join(dirname(fileURLToPath(import.meta.url)), "page.html"), "utf8");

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
  for (const f of x.frames) {
    if (!Number.isInteger(f?.id)) throw bad("frame id");
    for (const k of ["captured", "file", "place", "note", "v"]) if (typeof f[k] !== "string") throw bad(`frame ${f.id} ${k}`);
    for (const k of ["w", "h", "stars"]) if (!Number.isInteger(f[k])) throw bad(`frame ${f.id} ${k}`);
    if (![-1, 0, 1].includes(f.flag)) throw bad(`frame ${f.id} flag`);
    if (f.group !== null && !Number.isInteger(f.group)) throw bad(`frame ${f.id} group`);
  }
  return { slug: x.slug, title: x.title, note: typeof x.note === "string" ? x.note : "", frames: x.frames };
}

export function createSite(opts: SiteOptions): { server: Server; store: Store } {
  if (!opts.token) throw new Error("ZERNO_SITE_TOKEN is required");
  const imgDir = join(opts.data, "img");
  mkdirSync(imgDir, { recursive: true });
  const store = new Store(join(opts.data, "site.db"));
  const now = () => (opts.now ?? (() => new Date()))().toISOString().replace(/\.\d{3}Z$/, "Z");
  const html = page();

  const agent = (req: IncomingMessage) => req.headers.authorization === `Bearer ${opts.token}`;

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://site");
    const path = url.pathname;
    const m = req.method ?? "GET";

    if (m === "GET" && (path === "/" || path.startsWith("/s/"))) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(html);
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
    if (m === "POST" && path === "/api/decision") {
      const b = await json(req);
      if (!Number.isInteger(b?.id)) return send(res, 400, { error: "id" });
      try {
        return send(res, 200, store.decide(b.id, { flag: b.flag, stars: b.stars }, now()));
      } catch (e) {
        return send(res, 400, { error: (e as Error).message });
      }
    }

    if (path.startsWith("/api/agent/")) {
      if (!agent(req)) return send(res, 401, { error: "agent token required" });
      if (m === "GET" && path === "/api/agent/images")
        return send(res, 200, Object.fromEntries(readdirSync(imgDir).filter((n) => IMAGE.test(n)).map((n) => [n, statSync(join(imgDir, n)).size])));
      if (m === "GET" && path === "/api/agent/decisions") return send(res, 200, store.decisions());
      const img = path.match(/^\/api\/agent\/img\/(.+)$/);
      if (m === "PUT" && img) {
        if (!IMAGE.test(img[1])) return send(res, 400, { error: "image name is <id>-s.jpg or <id>-m.jpg" });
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
  const { server } = createSite({ data, token: process.env.ZERNO_SITE_TOKEN ?? "" });
  const port = Number(process.env.PORT ?? 8080);
  server.listen(port, () => console.log(`zerno site on :${port}, data ${data}`));
  for (const sig of ["SIGTERM", "SIGINT"] as const) process.on(sig, () => server.close(() => process.exit(0)));
}
