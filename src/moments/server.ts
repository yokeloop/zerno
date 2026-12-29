// moments: family albums on the open internet, each behind its own password. It knows
// nothing of grain: only the finished JPEG that `pnpm zerno moments push` copied into
// its folder are here, and it reads them, never writes. No dependencies beyond node.
//
//   ZERNO_MOMENTS_DATA    folder with one folder per album: album.json, auth.json, s/, m/, full/, *.zip
//   ZERNO_OPEN_HOST       the name of the photographer's open page; its series are in <data>/_open (open.ts)
//   ZERNO_MOMENTS_SECRET  file with the key that signs the visitors' cookies (default /secret)
//   PORT                  default 8080

import { createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export interface Photo {
  /** file name in s/, m/ and full/ */
  file: string;
  w: number;
  h: number;
  /** local time of the shot, 2026-10-23T13:44:44 */
  taken: string;
  /** changes with the edit, so a browser does not show its old copy */
  v?: number | string;
}
export interface Album {
  title: string;
  /** a line under the title */
  lead?: string;
  /** the layout of moments/src/templates; «days» when left out */
  template?: string;
  /** the photo over the head of the page */
  cover?: Photo;
  /** places in the order of the journey, in each its days, in each day its scenes */
  chapters: { name: string; photo?: Photo; days: { date: string; scenes: { title: string; photos: Photo[] }[] }[] }[];
  zips: { full?: number; screen?: number };
  /** what a messenger shows under the link, without the password: card.jpg with the title and the lead; changes with the picture */
  card?: string;
}
export interface Auth {
  salt: string;
  hash: string;
}

const HERE = dirname(fileURLToPath(import.meta.url));
const SLUG = /^[a-z0-9][a-z0-9-]{0,40}$/;
const FILE = /^[A-Za-z0-9-]+\.jpg$/;
const DAYS = 60;
const TRIES = 10;
const WINDOW = 15 * 60_000;

const ORIGIN = "https://moments.x9b.dev";
/** who may read the door to draw the card under a link; the search engines may not */
const CARDS = ["facebookexternalhit", "Facebot", "meta-externalfetcher", "TelegramBot", "WhatsApp", "Twitterbot"];
const AUTHOR = "https://www.instagram.com/helios_m42/";
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The head of an album's door for messengers. Only an album whose story asks for a card has one. */
function cardOf(slug: string, a: Album | null): string {
  if (!a?.card) return "";
  const about = [a.lead, "Фотограф: instagram.com/helios_m42"].filter(Boolean).join(" ");
  const og = { type: "article", site_name: "moments", locale: "ru_RU", title: a.title, description: about, url: `${ORIGIN}/${slug}`, image: `${ORIGIN}/${slug}/card.jpg?${a.card}`, "image:type": "image/jpeg", "image:width": "1200", "image:height": "630", "image:alt": a.title };
  return [
    ...Object.entries(og).map(([k, v]) => `<meta property="og:${k}" content="${esc(v)}">`),
    `<meta property="article:author" content="${AUTHOR}">`,
    `<meta name="author" content="@helios_m42">`,
    `<meta name="description" content="${esc(about)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
  ].join("\n");
}

const derive = (password: string, salt: string): Promise<Buffer> => new Promise((ok, no) => scrypt(password.normalize("NFKC").trim(), salt, 32, (e, k) => (e ? no(e) : ok(k))));

export async function makeAuth(password: string): Promise<Auth> {
  const salt = randomBytes(16).toString("hex");
  return { salt, hash: (await derive(password, salt)).toString("hex") };
}

const HEADERS = {
  "x-robots-tag": "noindex, nofollow, noarchive",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "strict-transport-security": "max-age=31536000",
  "content-security-policy": "default-src 'none'; img-src 'self'; font-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};

/** The open page is there to be found and shared: by search engines and messengers alike. */
const OPEN_HEADERS = { ...HEADERS, "x-robots-tag": "all", "referrer-policy": "strict-origin-when-cross-origin" };

/** The day in Asia/Bangkok. */
export const dayAt = (ms: number): string => new Date(ms + 7 * 3_600_000).toISOString().slice(0, 10);

/** The RSS feed of a Pinterest board: the photos whose day has come, the latest first (pins.ts gives the days). */
export function feedOf(board: { title: string; items: { key: string; slug: string; photo: string; file: string; title: string; text: string; day: string }[] }, origin: string, dir: string, today: string): string {
  const items = board.items.filter((p) => p.day <= today).reverse().flatMap((p) => {
    const f = join(dir, p.slug, "m", p.file), image = `${origin}/${p.slug}/m/${p.file}`;
    if (!existsSync(f)) return [];
    return [`<item><title>${esc(p.title)}</title><link>${origin}/${p.slug}?photo=${encodeURIComponent(p.photo)}</link><guid isPermaLink="false">${esc(p.key)}</guid><description>${esc(p.text)}</description><pubDate>${new Date(`${p.day}T00:00:00+07:00`).toUTCString()}</pubDate><enclosure url="${image}" length="${statSync(f).size}" type="image/jpeg"/><media:content url="${image}" medium="image" type="image/jpeg"/></item>`];
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>${esc(board.title)}</title><link>${origin}/</link><description>${esc(board.title)}, photographs by Ivan Hilkov</description>\n${items.join("\n")}\n</channel></rss>\n`;
}

export function createMoments(opts: { data: string; secret: string; openHost?: string; page?: string; now?: () => number }): Server {
  if (!opts.secret || opts.secret.length < 32) throw new Error("the cookie key is 32 characters or more");
  const clock = opts.now ?? Date.now;
  const page = (f: string) => readFileSync(join(opts.page ?? join(HERE, "page"), f));
  const read = <T,>(slug: string, f: string): T | null => {
    const p = join(opts.data, slug, f);
    return SLUG.test(slug) && existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as T) : null;
  };

  // the cookie names the album and dies with its password: the hash is part of what is signed
  const sign = (slug: string, until: number, auth: Auth) => createHmac("sha256", opts.secret).update(`${slug}|${until}|${auth.hash}`).digest("hex");
  function allowed(req: IncomingMessage, slug: string, auth: Auth | null): boolean {
    const c = (req.headers.cookie ?? "").split(/;\s*/).find((x) => x.startsWith("moments="))?.slice(8).split(".");
    if (!auth || !c || c.length !== 2 || !/^\d+$/.test(c[0]) || Number(c[0]) < clock()) return false;
    const want = Buffer.from(sign(slug, Number(c[0]), auth)), got = Buffer.from(c[1]);
    return want.length === got.length && timingSafeEqual(want, got);
  }

  // ten wrong passwords in a quarter of an hour from one address, then a pause
  const wrong = new Map<string, number[]>();
  const recent = (ip: string) => (wrong.get(ip) ?? []).filter((t) => t > clock() - WINDOW);
  // Traefik writes the address it saw into X-Real-Ip itself
  const ipOf = (req: IncomingMessage) => String(req.headers["x-real-ip"] ?? req.socket.remoteAddress ?? "");
  // one password at a time: scrypt is slow on purpose
  let queue: Promise<unknown> = Promise.resolve();
  let waiting = 0;

  function answer(res: ServerResponse, code: number, type: string, body: string | Buffer, more: Record<string, string> = {}): void {
    res.writeHead(code, { ...HEADERS, "content-type": type, "cache-control": "no-store", ...more });
    res.end(body);
  }
  const html = (res: ServerResponse, code: number, f: string, note = "", card = "") => answer(res, code, "text/html; charset=utf-8", page(f).toString("utf8").replace("<!--note-->", note).replace("<!--card-->", () => card));

  function file(req: IncomingMessage, res: ServerResponse, path: string, type: string, as?: string): void {
    if (!existsSync(path)) return answer(res, 404, "text/plain", "not found");
    const size = statSync(path).size;
    const head: Record<string, string> = { ...HEADERS, "content-type": type, "accept-ranges": "bytes", "cache-control": as ? "no-store" : "private, max-age=86400" };
    if (as) head["content-disposition"] = `attachment; filename="${as}"`;
    const r = (req.headers.range ?? "").match(/^bytes=(\d*)-(\d*)$/);
    let from = 0, to = size - 1, code = 200;
    if (r && (r[1] || r[2])) {
      from = r[1] ? Number(r[1]) : Math.max(0, size - Number(r[2]));
      to = r[1] && r[2] ? Math.min(Number(r[2]), size - 1) : size - 1;
      if (from > to) return answer(res, 416, "text/plain", "", { "content-range": `bytes */${size}` });
      code = 206;
      head["content-range"] = `bytes ${from}-${to}/${size}`;
    }
    res.writeHead(code, { ...head, "content-length": String(to - from + 1) });
    if (req.method === "HEAD") return void res.end();
    const s = createReadStream(path, { start: from, end: to });
    s.on("error", () => res.destroy());
    res.on("close", () => s.destroy());
    s.pipe(res);
  }

  async function login(req: IncomingMessage, res: ServerResponse, slug: string): Promise<void> {
    const ip = ipOf(req);
    if (recent(ip).length >= TRIES || waiting > 20) return html(res, 429, "login.html", "Слишком много попыток. Подождите 15 минут.");
    let raw = "";
    for await (const c of req) if ((raw += c).length > 2000) return html(res, 413, "login.html");
    const password = new URLSearchParams(raw).get("password") ?? "";
    const auth = read<Auth>(slug, "auth.json");
    waiting++;
    const run = queue.then(() => derive(password, auth?.salt ?? "no album"));
    queue = run.catch(() => {});
    let key: Buffer;
    try {
      key = await run;
    } finally {
      waiting--;
    }
    // an album that is not there answers exactly as a wrong password
    if (!auth || !timingSafeEqual(key, Buffer.from(auth.hash, "hex"))) {
      if (wrong.size > 10_000) wrong.clear();
      wrong.set(ip, [...recent(ip), clock()]);
      return html(res, 401, "login.html", "Пароль не подошёл. Попробуйте ещё раз.");
    }
    wrong.delete(ip);
    const until = clock() + DAYS * 86_400_000;
    answer(res, 303, "text/plain", "", { location: `/${slug}`, "set-cookie": `moments=${until}.${sign(slug, until, auth)}; Path=/${slug}; Max-Age=${DAYS * 86_400}; HttpOnly; Secure; SameSite=Lax` });
  }

  /** The built page: file names of Vite carry a hash of the content. */
  function built(_req: IncomingMessage, res: ServerResponse, path: string): void {
    const own = path.match(/^\/-\/(mark\.svg|favicon\.png|apple-touch-icon\.png|assets\/[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.(?:js|css|woff2))$/);
    if (!own || !existsSync(join(opts.page ?? join(HERE, "page"), own[1]))) return answer(res, 404, "text/plain", "not found");
    const type = { js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", svg: "image/svg+xml", png: "image/png", woff2: "font/woff2" }[own[1].split(".").at(-1)!]!;
    answer(res, 200, type, page(own[1]), { "cache-control": !own[1].startsWith("assets/") ? "no-cache" : "public, max-age=31536000, immutable" });
  }
  /** The photographer's own page: only what `zerno open push` put into _open, nothing of the albums behind a password. */
  function open(req: IncomingMessage, res: ServerResponse, path: string): void {
    const dir = join(opts.data, "_open"), origin = `https://${opts.openHost}`;
    const json = (f: string) => (existsSync(join(dir, f)) ? JSON.parse(readFileSync(join(dir, f), "utf8")) : null);
    const home = json("open.json");
    if (req.method !== "GET" && req.method !== "HEAD") return answer(res, 405, "text/plain", "", OPEN_HEADERS);
    if (path === "/healthz") return answer(res, 200, "text/plain", "ok");
    if (!home) return answer(res, 503, "text/plain", "nothing is open yet");
    const series = home.series as { slug: string; title: string; strip: Photo[] }[];
    if (path === "/robots.txt") return answer(res, 200, "text/plain", `User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`, OPEN_HEADERS);
    if (path === "/sitemap.xml") return answer(res, 200, "application/xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${["", ...series.map((s) => s.slug)].map((s) => `<url><loc>${origin}/${s}</loc></url>`).join("")}</urlset>\n`, OPEN_HEADERS);
    if (path === "/favicon.ico") return answer(res, 200, "image/png", page("favicon.png"), { ...OPEN_HEADERS, "cache-control": "public, max-age=86400" });
    if (path === "/open.json") return answer(res, 200, "application/json; charset=utf-8", JSON.stringify(home), OPEN_HEADERS);
    const feed = path.match(/^\/pins\/([a-z0-9-]+)\.xml$/)?.[1], board = feed && json("pins.json")?.boards.find((b: any) => b.slug === feed);
    if (board) return answer(res, 200, "application/rss+xml; charset=utf-8", feedOf(board, origin, dir, dayAt(clock())), OPEN_HEADERS);
    const at = path.match(/^\/([a-z0-9-]*)(?:\/(.*))?$/), slug = at?.[1] ?? "", rest = at?.[2] ?? "";
    const own = series.find((s) => s.slug === slug);
    if (!at || (slug && !own) || (!slug && rest)) return shown(res, 404, home, origin);
    if (!rest) return shown(res, 200, home, origin, own ? { slug, ...json(join(slug, "album.json")) } : undefined);
    if (rest === "album.json") return answer(res, 200, "application/json; charset=utf-8", readFileSync(join(dir, slug, "album.json")), OPEN_HEADERS);
    const img = rest.match(/^(s|m)\/([^/]+)$/);
    if (own && (rest === "card.jpg" || (img && FILE.test(img[2])))) {
      const f = join(dir, slug, rest);
      if (existsSync(f)) return answer(res, 200, "image/jpeg", readFileSync(f), { ...OPEN_HEADERS, "cache-control": img ? "public, max-age=31536000, immutable" : "public, max-age=3600" });
    }
    answer(res, 404, "text/plain", "not found", OPEN_HEADERS);
  }
  /** The page with the words a search engine and a messenger read before any script runs. */
  function shown(res: ServerResponse, code: number, home: any, origin: string, a?: any): void {
    const title = a ? `${a.title} – ${home.name}` : `${home.name}, photographs`, about = a ? `${a.lead} ${a.place}.` : home.about[0], url = `${origin}/${a?.slug ?? ""}`;
    const card = a ? `${origin}/${a.slug}/card.jpg` : home.wide ? `${origin}/${home.wide.slug}/card.jpg` : "";
    const og = { type: a ? "article" : "profile", site_name: home.name, locale: "en_GB", title, description: about, url, ...(card && { image: card, "image:type": "image/jpeg", "image:width": "1200", "image:height": "630" }) };
    const person = { "@type": "Person", name: home.name, url: `${origin}/`, sameAs: home.links.map((l: any) => l.url) };
    const data = a ? { "@context": "https://schema.org", "@type": "ImageGallery", name: a.title, description: a.lead, url, author: person } : { "@context": "https://schema.org", ...person, description: home.about.join(" ") };
    const head = [`<meta name="description" content="${esc(about)}">`, `<meta name="author" content="${esc(home.name)}">`, code === 200 ? `<link rel="canonical" href="${url}">` : `<meta name="robots" content="noindex">`,
      ...Object.entries(og).map(([k, v]) => `<meta property="og:${k}" content="${esc(String(v))}">`), `<meta name="twitter:card" content="summary_large_image">`,
      `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`].join("\n");
    answer(res, code, "text/html; charset=utf-8", page("open.html").toString("utf8").replace(/<title>[^<]*<\/title>/, () => `<title>${esc(title)}</title>`).replace("<!--card-->", () => head), OPEN_HEADERS);
  }

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const path = new URL(req.url ?? "/", "http://moments").pathname;
    const get = req.method === "GET" || req.method === "HEAD";
    const host = (req.headers.host ?? "").toLowerCase().replace(/:\d+$/, "");
    if (opts.openHost && host === opts.openHost) return !path.startsWith("/-/") ? open(req, res, path) : built(req, res, path);
    if (get && path === "/healthz") return answer(res, 200, "text/plain", "ok");
    if (get && path === "/robots.txt") return answer(res, 200, "text/plain", `${CARDS.map((a) => `User-agent: ${a}\n`).join("")}Allow: /\n\nUser-agent: *\nDisallow: /\n`);
    if (get && path === "/") return html(res, 200, "home.html");
    if (get && path === "/favicon.ico") return answer(res, 200, "image/png", page("favicon.png"), { "cache-control": "public, max-age=86400" });
    if (get && path.startsWith("/-/")) return built(req, res, path);

    const at = path.match(/^\/([a-z0-9-]+)(?:\/(.*))?$/);
    if (!at || !SLUG.test(at[1])) return answer(res, 404, "text/plain", "not found");
    const [, slug, rest = ""] = at;
    if (req.method === "POST" && rest === "") return login(req, res, slug);
    if (!get) return answer(res, 405, "text/plain", "");
    // the one picture and the words the photographer let out of the album
    if (rest === "card.jpg" && read<Album>(slug, "album.json")?.card) return answer(res, 200, "image/jpeg", readFileSync(join(opts.data, slug, "card.jpg")), { "cache-control": "public, max-age=86400" });
    if (!allowed(req, slug, read<Auth>(slug, "auth.json"))) return rest === "" ? html(res, 200, "login.html", "", cardOf(slug, read<Album>(slug, "album.json"))) : answer(res, 401, "text/plain", "password required");
    if (rest === "") return html(res, 200, "album.html");
    if (rest === "album.json") return answer(res, 200, "application/json; charset=utf-8", readFileSync(join(opts.data, slug, "album.json")));
    const img = rest.match(/^(s|m|full)\/([^/]+)$/);
    if (img && FILE.test(img[2])) return file(req, res, join(opts.data, slug, img[1], img[2]), "image/jpeg", img[1] === "full" ? img[2] : undefined);
    const zip = rest.match(/^(full|screen)\.zip$/);
    if (zip) return file(req, res, join(opts.data, slug, `${zip[1]}.zip`), "application/zip", `${slug}-${zip[1]}.zip`);
    answer(res, 404, "text/plain", "not found");
  }

  return createServer((req, res) => {
    route(req, res).catch((e) => {
      console.error((e as Error).message);
      if (!res.headersSent) answer(res, 500, "text/plain", "error");
      else res.destroy();
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 8080);
  createMoments({ data: process.env.ZERNO_MOMENTS_DATA || "./moments-data", page: process.env.ZERNO_MOMENTS_PAGE, openHost: process.env.ZERNO_OPEN_HOST || undefined, secret: readFileSync(process.env.ZERNO_MOMENTS_SECRET || "/secret", "utf8").trim() }).listen(port, () => console.log(`moments on :${port}`));
}
