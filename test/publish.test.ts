// The publish flow over a fake Graph API and a fake bucket: the refusals,
// the call order of a carousel and of a single frame, the history left by a
// failure, and the token never appearing in an error.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Api, Ig } from "../src/instagram.ts";
import { emptyPost, type Post } from "../src/post.ts";
import { preflight, publish, type PublishDeps } from "../src/publish.ts";
import type { Storage } from "../src/storage.ts";

const TOKEN = "made-up-token-0000";

interface Call {
  method: string;
  path: string;
  params: Record<string, string>;
}

function fakeApi(opts: { quota?: number; failOn?: string; statuses?: string[] } = {}) {
  const calls: Call[] = [];
  let n = 0;
  const statuses = [...(opts.statuses ?? [])];
  const api: Api = async (method, url, params) => {
    const path = new URL(url).pathname.replace(/^\/v\d+\.\d+\//, "");
    calls.push({ method, path, params });
    if (opts.failOn && path.endsWith(opts.failOn)) throw new Error(`${method} ${url}?access_token=${params.access_token}: boom`);
    if (path.endsWith("content_publishing_limit")) return { data: [{ quota_usage: opts.quota ?? 1, config: { quota_total: 100 } }] };
    if (path.endsWith("/media")) return { id: `c${++n}` };
    if (path.endsWith("/media_publish")) return { id: "m1" };
    if (params.fields === "status_code") return { status_code: statuses.shift() ?? "FINISHED" };
    if (params.fields === "permalink,timestamp") return { permalink: "https://www.instagram.com/p/fake/", timestamp: "2026-10-19T05:00:00+0000" };
    throw new Error(`unexpected ${method} ${path}`);
  };
  return { api, calls };
}

const okStorage: Storage = {
  put: async () => {},
  remove: async () => {},
  head: async () => ({ status: 200, type: "image/jpeg", length: 1 }),
};

function deps(api: Api, storage = okStorage): PublishDeps & { saved: number } {
  const ig: Ig = {
    cfg: { userId: "42", token: TOKEN, api: "https://graph.example/v25.0", tokenExpiresAt: null, file: "/dev/null" },
    api,
    sleep: async () => {},
    log: () => {},
  };
  const d = { ig, storage, log: () => {}, saved: 0, save: async () => {} } as PublishDeps & { saved: number };
  d.save = async () => {
    d.saved++;
  };
  return d;
}

function post(frames: number, status: Post["status"] = "approved"): Post {
  const p = emptyPost("003", "x", null);
  p.status = status;
  p.frames = Array.from({ length: frames }, (_, i) => `0${i + 1}-f.jpg`);
  p.urls = p.frames.map((f) => `https://img.example/photo/posts/003-x/${f}`);
  return p;
}

test("preflight: draft, missing urls, a dead URL and a used quota are refused", async () => {
  const { api } = fakeApi({ quota: 100 });
  const p = post(2, "draft");
  p.urls = null;
  const r = await preflight(p, [], deps(api));
  assert.equal(r.ok, false);
  assert.equal(r.problems.length, 3);
  const dead: Storage = { ...okStorage, head: async () => ({ status: 404, type: "text/html", length: 0 }) };
  const r2 = await preflight(post(1), [], deps(fakeApi().api, dead));
  assert.match(r2.problems[0], /HTTP 404/);
});

test("preflight: an existing media_id refuses; dry run creates nothing", async () => {
  const { api, calls } = fakeApi();
  const p = post(3);
  p.instagram = { media_id: "m0", permalink: null, container_id: null, children: [], published_at: null };
  const r = await preflight(p, [], deps(api));
  assert.match(r.problems[0], /уже опубликован/);
  const ok = await preflight(post(3), [], deps(api));
  assert.equal(ok.ok, true);
  assert.ok(calls.every((c) => c.method === "GET"));
});

test("preflight: a PUBLISHED container from a lost run refuses", async () => {
  const { api } = fakeApi({ statuses: ["PUBLISHED"] });
  const p = post(2);
  p.instagram = { media_id: null, permalink: null, container_id: "c9", children: [], published_at: null };
  const r = await preflight(p, [], deps(api));
  assert.match(r.problems.join(" "), /PUBLISHED/);
});

test("publish: a carousel is children → wait → CAROUSEL → wait → media_publish → permalink", async () => {
  const { api, calls } = fakeApi({ statuses: ["IN_PROGRESS", "FINISHED", "FINISHED"] });
  const p = post(2);
  p.alt_text = { "02-f.jpg": "лодка на закате" };
  const d = deps(api);
  await publish(p, "подпись #x", d);
  const posts = calls.filter((c) => c.method === "POST");
  assert.equal(posts.length, 4);
  assert.equal(posts[0].params.is_carousel_item, "true");
  assert.equal(posts[0].params.caption, undefined);
  assert.equal(posts[1].params.alt_text, "лодка на закате");
  assert.equal(posts[2].params.media_type, "CAROUSEL");
  assert.equal(posts[2].params.children, "c1,c2");
  assert.equal(posts[2].params.caption, "подпись #x");
  assert.equal(posts[3].params.creation_id, "c3");
  assert.equal(p.status, "published");
  assert.deepEqual(
    { ...p.instagram },
    { media_id: "m1", permalink: "https://www.instagram.com/p/fake/", container_id: "c3", children: ["c1", "c2"], published_at: "2026-10-19T05:00:00Z" },
  );
  assert.deepEqual(p.history.map((h) => h.event), ["containers_created", "publish_requested", "published", "permalink"]);
  assert.ok(d.saved >= 4);
  assert.ok(calls.every((c) => c.params.access_token === TOKEN));
});

test("publish: a single frame is one container with the caption, no is_carousel_item", async () => {
  const { api, calls } = fakeApi();
  await publish(post(1), "одна", deps(api));
  const media = calls.filter((c) => c.path.endsWith("/media"));
  assert.equal(media.length, 1);
  assert.equal(media[0].params.caption, "одна");
  assert.equal(media[0].params.is_carousel_item, undefined);
});

test("publish: a failure records the containers and the error, without the token", async () => {
  const { api } = fakeApi({ failOn: "media_publish" });
  const p = post(2);
  await assert.rejects(publish(p, "c", deps(api)), (e: Error) => !e.message.includes(TOKEN));
  const last = p.history.at(-1)!;
  assert.equal(last.event, "publish_failed");
  assert.deepEqual(last.containers, ["c1", "c2", "c3"]);
  assert.ok(!String(last.error).includes(TOKEN));
  assert.equal(p.status, "approved");
  assert.equal(p.instagram?.container_id, "c3");
});

test("publish: an ERROR container stops the run", async () => {
  const { api } = fakeApi({ statuses: ["ERROR"] });
  const p = post(1);
  await assert.rejects(publish(p, "c", deps(api)), /ERROR/);
  assert.equal(p.history.at(-1)!.event, "publish_failed");
});
