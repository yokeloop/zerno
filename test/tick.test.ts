// tick over an in-memory bucket and a fake Graph API: nothing due, one post
// per run oldest first, the .publishing marker held and stale, a late post,
// a refusal taking the post off the queue, a failure kept for a retry and the
// third one taking it off, and --dry-run writing nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Api, Ig } from "../src/instagram.ts";
import { emptyPost, type Post } from "../src/post.ts";
import type { ListedObject, S3Client } from "../src/s3.ts";
import type { Storage } from "../src/storage.ts";
import { tick, type TickDeps } from "../src/tick.ts";

const TOKEN = "made-up-token-0000";
const NOW = new Date("2026-10-22T12:05:00Z");

function memBucket(seed: Record<string, string> = {}) {
  const objects = new Map<string, string>(Object.entries(seed));
  const writes: string[] = [];
  const client: S3Client = {
    get: async (k) => (objects.has(k) ? Buffer.from(objects.get(k)!) : null),
    put: async (k, body) => {
      writes.push(k);
      objects.set(k, typeof body === "string" ? body : Buffer.from(body).toString());
    },
    remove: async (k) => {
      writes.push(`rm ${k}`);
      objects.delete(k);
    },
    list: async (prefix) =>
      [...objects.keys()].filter((k) => k.startsWith(prefix)).sort().map((key): ListedObject => ({ key, lastModified: "", size: 1 })),
  };
  return { client, objects, writes, json: (k: string) => JSON.parse(objects.get(k)!) as Post };
}

function post(n: string, publishAt: string, status: Post["status"] = "queued"): Post {
  const p = emptyPost(n, "x", null);
  p.status = status;
  p.publish_at = publishAt;
  p.frames = ["01-a.jpg", "02-b.jpg"];
  p.urls = p.frames.map((f) => `https://img.example/photo/posts/${n}-x/${f}`);
  p.history = [{ at: "2026-10-21T00:00:00Z", event: "scheduled", publish_at: publishAt }];
  return p;
}

function seed(...posts: Post[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of posts) {
    out[`posts/${p.number}-x/post.json`] = JSON.stringify(p);
    out[`posts/${p.number}-x/caption.txt`] = `caption ${p.number}\n`;
    out[`posts/${p.number}-x/01-a.jpg`] = "jpg";
  }
  return out;
}

function fakeApi(opts: { failOn?: string; quota?: number } = {}) {
  const calls: Array<{ method: string; path: string; params: Record<string, string> }> = [];
  let n = 0;
  const api: Api = async (method, url, params) => {
    const path = new URL(url).pathname;
    calls.push({ method, path, params });
    if (opts.failOn && path.endsWith(opts.failOn)) throw new Error(`${url}?access_token=${params.access_token}: boom`);
    if (path.endsWith("content_publishing_limit")) return { data: [{ quota_usage: opts.quota ?? 0, config: { quota_total: 100 } }] };
    if (path.endsWith("/media")) return { id: `c${++n}` };
    if (path.endsWith("/media_publish")) return { id: "m1" };
    if (params.fields === "status_code") return { status_code: "FINISHED" };
    if (params.fields === "permalink,timestamp") return { permalink: "https://www.instagram.com/p/fake/", timestamp: "2026-10-22T12:06:00+0000" };
    throw new Error(`unexpected ${method} ${path}`);
  };
  return { api, calls };
}

const okStorage: Storage = { put: async () => {}, remove: async () => {}, head: async () => ({ status: 200, type: "image/jpeg", length: 1 }) };

function deps(client: S3Client, api: Api, extra: Partial<TickDeps> = {}) {
  const lines: string[] = [];
  const ig: Ig = { cfg: { userId: "42", token: TOKEN, api: "https://graph.example/v25.0", tokenExpiresAt: null, file: "/dev/null" }, api, sleep: async () => {}, log: () => {} };
  const d: TickDeps = {
    client,
    prefix: "posts",
    ig,
    storage: okStorage,
    log: (m) => lines.push(m),
    out: (m) => lines.push(m),
    now: () => NOW,
    host: "dirac",
    pid: 7,
    dryRun: false,
    sleep: async () => {},
    ...extra,
  };
  return { d, lines };
}

test("tick: nothing dated today or earlier is a quiet exit that writes nothing", async () => {
  const b = memBucket(seed(post("003", "2026-10-23T12:00:00Z"), post("004", "2026-10-20T12:00:00Z", "approved")));
  const { api, calls } = fakeApi();
  const { d, lines } = deps(b.client, api);
  assert.deepEqual(await tick(d), { ok: true, published: null });
  assert.deepEqual(b.writes, []);
  assert.deepEqual(lines, []);
  assert.equal(calls.length, 0);
});

test("tick: a post waits for its hour", async () => {
  const b = memBucket(seed(post("003", "2026-10-22T16:00:00Z")));
  const early = deps(b.client, fakeApi().api, { now: () => new Date("2026-10-22T15:59:59Z") });
  assert.deepEqual(await tick(early.d), { ok: true, published: null });
  const { d } = deps(b.client, fakeApi().api, { now: () => new Date("2026-10-22T16:00:00Z") });
  assert.equal((await tick(d)).published, "003-x");
});

test("tick: publishes only the oldest due post, writes post.json back, removes the marker", async () => {
  const b = memBucket(seed(post("003", "2026-10-22T12:00:00Z"), post("004", "2026-10-22T11:50:00Z")));
  const { api, calls } = fakeApi();
  const { d } = deps(b.client, api);
  assert.deepEqual(await tick(d), { ok: true, published: "004-x" });
  const p = b.json("posts/004-x/post.json");
  assert.equal(p.status, "published");
  assert.equal(p.instagram?.media_id, "m1");
  assert.equal(p.instagram?.permalink, "https://www.instagram.com/p/fake/");
  assert.deepEqual(p.history.map((h) => h.event), ["scheduled", "publish_started", "containers_created", "publish_requested", "published", "permalink"]);
  assert.equal(p.history[1].by, "dirac");
  assert.equal(b.json("posts/003-x/post.json").status, "queued");
  assert.equal(b.objects.has("posts/004-x/.publishing"), false);
  assert.equal(b.writes[0], "posts/004-x/.publishing");
  assert.equal(b.writes.at(-1), "rm posts/004-x/.publishing");
  const carousel = calls.find((c) => c.params.media_type === "CAROUSEL")!;
  assert.equal(carousel.params.caption, "caption 004");
  assert.ok(calls.filter((c) => c.params.image_url).every((c) => c.params.image_url.startsWith("https://img.example/photo/posts/004-x/")));
});

test("tick: a marker under 30 minutes old waits; an older one is taken over", async () => {
  const p = post("003", "2026-10-22T12:00:00Z");
  const held = memBucket({ ...seed(p), "posts/003-x/.publishing": JSON.stringify({ at: "2026-10-22T11:50:00Z", host: "dirac", pid: 1 }) });
  const r1 = deps(held.client, fakeApi().api);
  assert.deepEqual(await tick(r1.d), { ok: true, published: null });
  assert.match(r1.lines.join("\n"), /held by another run/);
  assert.deepEqual(held.writes, []);
  const stale = memBucket({ ...seed(p), "posts/003-x/.publishing": JSON.stringify({ at: "2026-10-22T11:00:00Z", host: "dirac", pid: 1 }) });
  const r2 = deps(stale.client, fakeApi().api);
  assert.equal((await tick(r2.d)).published, "003-x");
  assert.match(r2.lines.join("\n"), /older than 30 minutes/);
});

test("tick: a post over an hour late is taken off for the photographer, the one on time goes out", async () => {
  const b = memBucket(seed(post("003", "2026-10-20T12:00:00Z"), post("004", "2026-10-22T11:04:00Z"), post("005", "2026-10-22T12:00:00Z")));
  const dry = deps(b.client, fakeApi().api, { dryRun: true });
  await tick(dry.d);
  assert.deepEqual(b.writes, [], "a dry run only says it");
  const { api, calls } = fakeApi();
  const { d } = deps(b.client, api);
  assert.equal((await tick(d)).published, "005-x");
  for (const n of ["003", "004"]) {
    const p = b.json(`posts/${n}-x/post.json`);
    assert.deepEqual([p.status, p.history.at(-1)!.event], ["approved", "missed"]);
  }
  assert.equal(calls.filter((c) => c.path.endsWith("/media_publish")).length, 1);
  assert.equal((await tick(d)).published, null, "nothing comes back by itself");
});

test("tick: a refusal (dead frame URL, missing caption) takes the post off the queue", async () => {
  const s = seed(post("003", "2026-10-22T12:00:00Z"));
  delete s["posts/003-x/caption.txt"];
  const b = memBucket(s);
  const dead: Storage = { ...okStorage, head: async () => ({ status: 404, type: "text/html", length: 0 }) };
  const { api, calls } = fakeApi();
  const { d } = deps(b.client, api, { storage: dead });
  assert.deepEqual(await tick(d), { ok: false, published: null });
  const p = b.json("posts/003-x/post.json");
  assert.equal(p.status, "approved");
  assert.equal(p.history.at(-1)!.event, "tick_refused");
  assert.ok((p.history.at(-1)!.problems as string[]).some((x) => /no caption file/.test(x)));
  assert.ok(calls.every((c) => c.method === "GET"));
  assert.equal(b.objects.has("posts/003-x/.publishing"), false);
});

test("tick: a failure stays queued for a retry; the third one unqueues; the token never leaks", async () => {
  const b = memBucket(seed(post("003", new Date().toISOString())));
  const { api } = fakeApi({ failOn: "media_publish" });
  for (let i = 1; i <= 3; i++) {
    // history carries the real clock, so the runs are set twenty minutes apart on it
    const { d, lines } = deps(b.client, api, { now: () => new Date(Date.now() + i * 19 * 60_000) });
    assert.deepEqual(await tick(d), { ok: false, published: null });
    assert.ok(!lines.join("\n").includes(TOKEN));
    const p = b.json("posts/003-x/post.json");
    assert.equal(p.status, i < 3 ? "queued" : "approved");
  }
  const p = b.json("posts/003-x/post.json");
  assert.equal(p.history.at(-1)!.event, "unqueued");
  assert.ok(!JSON.stringify(p).includes(TOKEN));
});

test("tick: unscheduled on the laptop between list and marker is skipped", async () => {
  const b = memBucket(seed(post("003", "2026-10-22T12:00:00Z")));
  const get = b.client.get;
  let reads = 0;
  b.client.get = async (k) => {
    if (k === "posts/003-x/post.json" && ++reads === 2) return Buffer.from(JSON.stringify(post("003", "2026-10-22T12:00:00Z", "approved")));
    return get(k);
  };
  const { api, calls } = fakeApi();
  const { d, lines } = deps(b.client, api);
  assert.deepEqual(await tick(d), { ok: true, published: null });
  assert.match(lines.join("\n"), /already approved/);
  assert.equal(calls.length, 0);
});

test("tick --dry-run: checks, creates nothing, writes nothing", async () => {
  const b = memBucket(seed(post("003", "2026-10-22T12:00:00Z")));
  const { api, calls } = fakeApi();
  const { d, lines } = deps(b.client, api, { dryRun: true });
  assert.deepEqual(await tick(d), { ok: true, published: null });
  assert.deepEqual(b.writes, []);
  assert.ok(calls.every((c) => c.method === "GET"));
  assert.match(lines.join("\n"), /ok to publish/);
});
