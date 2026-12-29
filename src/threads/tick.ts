// One run of the Threads publisher, by a timer on dirac every ten minutes (deploy/threads). It asks grain
// for the approved post whose slot is open, has Threads fetch the photos from the photographer's open page,
// publishes them as a carousel and tells grain and the photographer. grain keeps the queue: a post is given
// out once, so two runs never publish the same one. No dependencies beyond node; it is copied as one file.
//
//   ~/.config/photo-post/threads.env   THREADS_USER_ID, THREADS_TOKEN, THREADS_TOKEN_EXPIRES_AT (renewed here),
//                                      GRAIN_URL (tailnet), GRAIN_KEY (threads only)
//   --check   the token, grain and the page answer; nothing is published

import { spawnSync } from "node:child_process";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export interface Photo { key: string; file: string; alt: string }
export interface Post { n: number; name: string; text: string; topic: string; photos: Photo[]; state: string; slot: string | null; permalink: string | null }
export interface Deps {
  /** a call of the Threads API; throws with the words of the error, never with the token */
  threads: (method: "GET" | "POST", path: string, params?: Record<string, string>) => Promise<any>;
  grain: (method: "GET" | "POST", path: string, body?: unknown) => Promise<any>;
  /** a public file of the open page */
  open: (path: string, head?: boolean) => Promise<{ ok: boolean; type: string; json: () => Promise<any> }>;
  tell: (note: { title: string; text?: string; photo?: string; button?: string; url?: string }) => void;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  log: (line: string) => void;
}
export const OPEN = "https://helios-m42.x9b.dev", GRAIN_PAGE = "https://photo.x9b.dev/queue?at=threads";

/** The photo by the name it has on the page now: a new render has a new name. */
async function addresses(d: Deps, photos: Photo[]): Promise<string[]> {
  const albums = new Map<string, string[]>();
  const out: string[] = [];
  for (const p of photos) {
    const [slug, name] = p.key.split("/");
    if (!albums.has(slug)) {
      const r = await d.open(`/${slug}/album.json`);
      if (!r.ok) throw new Error(`the open page has no series ${slug}`);
      albums.set(slug, ((await r.json()).photos as { file: string }[]).map((x) => x.file));
    }
    const file = albums.get(slug)!.find((f) => f === `${name}.jpg` || f.startsWith(`${name}-`));
    if (!file) throw new Error(`photo ${p.key} is no longer open`);
    const seen = await d.open(`/${slug}/m/${file}`, true);
    if (!seen.ok || seen.type !== "image/jpeg") throw new Error(`photo ${p.key} does not answer`);
    out.push(`${OPEN}/${slug}/m/${file}`);
  }
  return out;
}

async function ready(d: Deps, id: string): Promise<void> {
  for (let i = 0; i < 60; i++) {
    const s = await d.threads("GET", id, { fields: "status,error_message" });
    if (s.status === "FINISHED") return;
    if (s.status === "ERROR" || s.status === "EXPIRED") throw new Error(`Threads refused a photo: ${s.error_message ?? s.status}`);
    await d.sleep(5000);
  }
  throw new Error("Threads did not finish the photos in time");
}

/** Publishes the post grain gives out, if any. */
export async function publishNext(d: Deps, user: string): Promise<Post | null> {
  const post = (await d.grain("POST", "/api/agent/threads/claim", {})).post as Post | null;
  if (!post) return null;
  const settle = (b: unknown) => d.grain("POST", `/api/agent/threads/${post.n}/settle`, b);
  let carousel = "", urls: string[] = [];
  const from = d.now();
  try {
    urls = await addresses(d, post.photos);
    const children: string[] = [];
    for (const [i, p] of post.photos.entries()) children.push((await d.threads("POST", `${user}/threads`, { media_type: "IMAGE", image_url: urls[i], is_carousel_item: "true", ...(p.alt && { alt_text: p.alt }) })).id);
    for (const id of children) await ready(d, id);
    carousel = (await d.threads("POST", `${user}/threads`, { media_type: "CAROUSEL", children: children.join(","), text: post.text, ...(post.topic && { topic_tag: post.topic }) })).id;
    await ready(d, carousel);
  } catch (e) {
    // nothing is out yet: the next run tries again, grain counts
    const error = (e as Error).message, now = (await settle({ state: "again", error })).posts.find((p: Post) => p.n === post.n);
    d.log(`thread ${post.n}: ${error}`);
    if (now?.state === "failed") d.tell({ title: `Threads: ${post.name} did not go out`, text: error, button: "Open the queue", url: GRAIN_PAGE });
    return post;
  }
  let media = "";
  try {
    media = (await d.threads("POST", `${user}/threads_publish`, { creation_id: carousel })).id;
  } catch (e) {
    // the answer was lost or it was a refusal: only the profile knows whether the post is out
    await d.sleep(20_000);
    const last = await d.threads("GET", `${user}/threads`, { fields: "id,timestamp,text", limit: "5" }).catch(() => ({ data: [] }));
    media = last.data.find((x: any) => Date.parse(x.timestamp) >= from && (x.text ?? "").trim() === post.text)?.id ?? "";
    if (!media) {
      const error = (e as Error).message;
      await settle({ state: "failed", error });
      d.log(`thread ${post.n}: ${error}`);
      d.tell({ title: `Threads: ${post.name} did not go out`, text: error, button: "Open the queue", url: GRAIN_PAGE });
      return post;
    }
  }
  const permalink = await d.threads("GET", media, { fields: "permalink" }).then((x) => x.permalink as string, () => null);
  await settle({ state: "published", permalink });
  d.log(`thread ${post.n}: published ${permalink ?? media}`);
  d.tell({ title: `Threads: ${post.name} is out`, text: `${post.photos.length} photos, topic ${post.topic}`, photo: urls[0], button: "Open on Threads", url: permalink ?? "https://www.threads.com/@helios_m42" });
  return post;
}

/** How the posts of the last two weeks do, into grain. */
export async function readStats(d: Deps, user: string): Promise<number> {
  const mine = ((await d.grain("GET", "/api/agent/threads")).posts as Post[]).filter((p) => p.state === "published" && p.permalink && p.slot && d.now() - Date.parse(`${p.slot.replace(" ", "T")}:00+07:00`) < 14 * 86_400_000);
  if (!mine.length) return 0;
  const list = (await d.threads("GET", `${user}/threads`, { fields: "id,permalink", limit: "60" })).data as { id: string; permalink: string }[];
  let k = 0;
  for (const p of mine) {
    const id = list.find((x) => x.permalink === p.permalink)?.id;
    if (!id) continue;
    const got = (await d.threads("GET", `${id}/insights`, { metric: "views,likes,replies,reposts,quotes,shares" })).data as { name: string; values: { value: number }[] }[];
    const of = (n: string) => got.find((x) => x.name === n)?.values?.[0]?.value ?? 0;
    await d.grain("POST", `/api/agent/threads/${p.n}/settle`, { stats: { views: of("views"), likes: of("likes"), replies: of("replies"), reposts: of("reposts"), quotes: of("quotes"), shares: of("shares") } });
    k++;
  }
  return k;
}

const API = "https://graph.threads.net";
async function main(): Promise<void> {
  const file = process.env.THREADS_ENV || join(homedir(), ".config/photo-post/threads.env");
  const read = () => Object.fromEntries(readFileSync(file, "utf8").split("\n").filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
  const e = read();
  for (const k of ["THREADS_USER_ID", "THREADS_TOKEN", "GRAIN_URL", "GRAIN_KEY"]) if (!e[k]) throw new Error(`${k} is missing in ${file}`);
  const clean = (s: string) => s.replaceAll(e.THREADS_TOKEN, "***").replaceAll(e.GRAIN_KEY, "***");
  const d: Deps = {
    threads: async (method, path, params = {}) => {
      const q = new URLSearchParams({ ...params, access_token: e.THREADS_TOKEN }), url = `${API}/${path.startsWith("refresh_") ? "" : "v1.0/"}${path}`;
      const r = await fetch(method === "GET" ? `${url}?${q}` : url, { method, body: method === "POST" ? q : undefined, signal: AbortSignal.timeout(60_000) }).catch((x) => { throw new Error(clean(`Threads does not answer: ${x.message}`)); });
      const b: any = await r.json().catch(() => ({}));
      if (!r.ok || b.error) throw new Error(clean(`Threads ${r.status}: ${b.error?.error_user_msg ?? b.error?.message ?? "no words"}`));
      return b;
    },
    grain: async (method, path, body) => {
      const r = await fetch(e.GRAIN_URL + path, { method, headers: { authorization: `Bearer ${e.GRAIN_KEY}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
      const b: any = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`grain ${r.status}: ${b.error ?? path}`);
      return b;
    },
    open: async (path, head) => {
      const r = await fetch(OPEN + path, { method: head ? "HEAD" : "GET", signal: AbortSignal.timeout(30_000) });
      return { ok: r.ok, type: (r.headers.get("content-type") ?? "").split(";")[0], json: () => r.json() };
    },
    tell: (note) => {
      const r = spawnSync(join(homedir(), ".local/bin/grain-bot"), ["notify"], { input: JSON.stringify(note), encoding: "utf8", timeout: 60_000 });
      if (r.status !== 0) console.error(`Telegram was not told: ${(r.stderr || r.error?.message || "").trim()}`);
    },
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    now: Date.now,
    log: (l) => console.log(clean(l)),
  };
  const left = Math.floor((Date.parse(e.THREADS_TOKEN_EXPIRES_AT ?? "") - Date.now()) / 86_400_000);
  if (process.argv.includes("--check")) {
    const me = await d.threads("GET", "me", { fields: "username" }), q = (await d.grain("GET", "/api/agent/threads")).posts as Post[];
    console.log(`@${me.username}, the token has ${left} days; grain: ${q.length} posts, ${q.filter((p) => p.state === "approved").length} approved; the page ${(await d.open("/open.json")).ok ? "answers" : "does not answer"}`);
    return;
  }
  await publishNext(d, e.THREADS_USER_ID);
  if (!(left > 10)) {
    const t = await d.threads("GET", "refresh_access_token", { grant_type: "th_refresh_token" });
    const at = new Date(Date.now() + t.expires_in * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
    const text = readFileSync(file, "utf8").replace(/^THREADS_TOKEN=.*$/m, () => `THREADS_TOKEN=${t.access_token}`).replace(/^THREADS_TOKEN_EXPIRES_AT=.*$/m, () => `THREADS_TOKEN_EXPIRES_AT=${at}`);
    writeFileSync(`${file}.tmp`, text, { mode: 0o600 });
    renameSync(`${file}.tmp`, file);
    e.THREADS_TOKEN = t.access_token;
    console.log(`the token is renewed until ${at}`);
  }
  // every three hours, once
  const at = new Date();
  if (at.getUTCHours() % 3 === 0 && at.getUTCMinutes() < 10) console.log(`stats of ${await readStats(d, e.THREADS_USER_ID)} posts`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((e) => { console.error((e as Error).message); process.exit(1); });
