// Threads: the slots, the queue in grain, the key of the publisher, and what one run does when things go wrong.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { threadsKey } from "../src/site/auth.ts";
import { createSite } from "../src/site/server.ts";
import { checkThread, comingSlots, openSlot } from "../src/site/threads.ts";
import { owner } from "./login.ts";
import { publishNext, readStats, type Deps } from "../src/threads/tick.ts";

const TOKEN = "t".repeat(32), at = (s: string) => new Date(`${s}:00+07:00`);
const thread = (name: string, ids: number[]) => ({ name, text: `Text of ${name}`, topic: "Street Photography", photos: ids.map((i) => ({ key: `s/${i}`, file: `${i}-abcdef12.jpg`, alt: `Photo ${i}` })) });

async function site(start: string) {
  let now = at(start);
  const data = mkdtempSync(join(tmpdir(), "zerno-threads-"));
  owner(data, TOKEN);
  const { server, store } = createSite({ data, token: TOKEN, now: () => now });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, body?: unknown, key = TOKEN) => {
    const r = await fetch(base + path, { method, headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { code: r.status, b: (await r.json()) as any };
  };
  return { call, set: (s: string) => (now = at(s)), time: () => now.getTime(), end: () => (server.close(), store.close()) };
}

test("threads: two slots a day, open for an hour", () => {
  assert.deepEqual(comingSlots(at("2026-12-30T13:00").getTime(), 3), ["2026-12-30 16:20", "2026-12-31 13:00", "2026-12-31 16:20"]);
  assert.deepEqual(["2026-12-30T12:59", "2026-12-30T13:00", "2026-12-30T14:00", "2026-12-30T14:10", "2026-12-30T16:25"].map((s) => openSlot(at(s).getTime())), [null, "2026-12-30 13:00", "2026-12-30 13:00", null, "2026-12-30 16:20"]);
});

test("threads: a post is checked: English only, at most twenty photos, no photo twice", () => {
  assert.equal(checkThread(thread("a", [1, 2])).photos.length, 2);
  assert.throws(() => checkThread({ ...thread("a", [1, 2]), text: "Улица" }), /English/);
  assert.throws(() => checkThread(thread("a", Array.from({ length: 21 }, (_, i) => i))), /2 to 20/);
  assert.throws(() => checkThread(thread("a", [1, 1])), /twice/);
  assert.throws(() => checkThread({ ...thread("a", [1, 2]), topic: "a.b" }), /topic/);
});

test("threads: only what is approved goes out, one a slot, the drafts wait behind", async () => {
  const s = await site("2026-12-30T10:00");
  try {
    await s.call("PUT", "/api/agent/threads", [thread("one", [1, 2]), thread("two", [3, 4]), thread("three", [5, 6])]);
    const claim = async () => (await s.call("POST", "/api/agent/threads/claim", {})).b.post;
    s.set("2026-12-30T13:05");
    assert.equal(await claim(), null);
    let q = (await s.call("POST", "/api/threads/approve", { posts: [{ n: 2, rev: 1 }, { n: 3, rev: 1 }] })).b.posts;
    assert.deepEqual(q.map((p: any) => [p.n, p.state, p.plan]), [[1, "draft", "2026-12-31 16:20"], [2, "approved", "2026-12-30 16:20"], [3, "approved", "2026-12-31 13:00"]]);
    assert.equal((await claim()).n, 2);
    assert.equal(await claim(), null);
    await s.call("POST", "/api/agent/threads/2/settle", { state: "published", permalink: "https://t/2" });
    s.set("2026-12-30T13:15");
    assert.equal(await claim(), null);
    // a change takes the approval back, an old revision is not approved
    q = (await s.call("PUT", "/api/threads/3", { text: "New words" })).b.posts;
    assert.deepEqual([q[2].state, q[2].rev], ["draft", 2]);
    assert.equal((await s.call("POST", "/api/threads/approve", { posts: [{ n: 3, rev: 1 }] })).code, 409);
    assert.equal((await s.call("PUT", "/api/threads/2", { text: "x" })).code, 409);
    // new drafts of the agent replace the old drafts only, and never repeat a photo that is out
    assert.equal((await s.call("PUT", "/api/agent/threads", [thread("again", [3, 9])])).code, 409);
    q = (await s.call("PUT", "/api/agent/threads", [thread("four", [1, 9])])).b.posts;
    assert.deepEqual(q.map((p: any) => p.name), ["two", "four"]);
  } finally { s.end(); }
});

test("threads: the publisher's key opens its queue and nothing else; without a login there is nothing", async () => {
  const s = await site("2026-12-30T10:00"), key = threadsKey(TOKEN);
  try {
    assert.equal((await s.call("GET", "/api/agent/threads", undefined, key)).code, 200);
    assert.equal((await s.call("PUT", "/api/agent/threads", [], key)).code, 403);
    assert.equal((await s.call("GET", "/api/agent/edits", undefined, key)).code, 403);
    assert.equal((await s.call("POST", "/api/threads/approve", { posts: [] }, key)).code, 403);
    for (const p of ["/api/threads", "/api/pins", "/api/agent/threads"]) assert.equal((await s.call("GET", p, undefined, "no")).code, 401);
  } finally { s.end(); }
});

/** Threads as the publisher sees it; `fail` names the call that breaks. */
function world(s: Awaited<ReturnType<typeof site>>, fail?: (path: string, params: any) => string | void) {
  const calls: any[] = [], told: any[] = [], profile: any[] = [];
  let id = 0;
  const d: Deps = {
    threads: async (_m, path, params = {}) => {
      calls.push([path, params]);
      const why = fail?.(path, params);
      if (path.endsWith("_publish") && why !== "refused") profile.push({ id: "m1", timestamp: new Date(s.time() + 1000).toISOString(), text: "Text of one", permalink: "https://t/1" });
      if (why) throw new Error(why);
      if (path.endsWith("/insights")) return { data: [{ name: "views", values: [{ value: 7 }] }] };
      if (path === "u/threads" && params.fields) return { data: profile };
      return params.fields?.includes("status") ? { status: "FINISHED" } : params.fields ? { permalink: "https://t/1" } : { id: path.endsWith("_publish") ? "m1" : `c${++id}` };
    },
    grain: async (m, path, body) => { const r = await s.call(m, path, body, threadsKey(TOKEN)); if (r.code !== 200) throw new Error(r.b.error); return r.b; },
    open: async (path) => ({ ok: true, type: path.endsWith(".json") ? "application/json" : "image/jpeg", json: async () => ({ photos: [1, 2, 3].map((i) => ({ file: `${i}-00ff00ff.jpg` })) }) }),
    tell: (n) => told.push(n), sleep: async () => {}, now: () => s.time(), log: () => {},
  };
  return { d, calls, told };
}
const ready = async () => {
  const s = await site("2026-12-30T13:00");
  await s.call("PUT", "/api/agent/threads", [thread("one", [1, 2])]);
  await s.call("POST", "/api/threads/approve", { posts: [{ n: 1, rev: 1 }] });
  return s;
};
const state = async (s: any) => { const p = (await s.call("GET", "/api/agent/threads")).b.posts[0]; return [p.state, p.permalink, p.error]; };

test("threads: a run publishes a carousel with the photos as the page names them now, and tells it", async () => {
  const s = await ready();
  try {
    const w = world(s);
    await publishNext(w.d, "u");
    assert.deepEqual(w.calls[0], ["u/threads", { media_type: "IMAGE", image_url: "https://helios-m42.x9b.dev/s/m/1-00ff00ff.jpg", is_carousel_item: "true", alt_text: "Photo 1" }]);
    assert.deepEqual(w.calls.find((c) => c[1].media_type === "CAROUSEL")[1], { media_type: "CAROUSEL", children: "c1,c2", text: "Text of one", topic_tag: "Street Photography" });
    assert.deepEqual(await state(s), ["published", "https://t/1", null]);
    assert.deepEqual([w.told.length, w.told[0].title, w.told[0].url], [1, "Threads: one is out", "https://t/1"]);
    assert.equal(await publishNext(w.d, "u"), null);
    assert.equal(await readStats(w.d, "u"), 1);
    assert.equal((await s.call("GET", "/api/threads")).b.posts[0].stats.views, 7);
  } finally { s.end(); }
});

test("threads: a failure before the publish is tried again, three times, then told once", async () => {
  const s = await ready();
  try {
    const w = world(s, (_p, x) => (x.media_type === "CAROUSEL" ? "no carousel" : undefined));
    for (let i = 0; i < 3; i++) await publishNext(w.d, "u");
    assert.deepEqual(await state(s), ["failed", null, "no carousel"]);
    assert.equal(w.told.length, 1);
    assert.equal(await publishNext(w.d, "u"), null);
  } finally { s.end(); }
});

test("threads: a lost answer of the publish is looked up on the profile, never sent twice", async () => {
  const lost = await ready(), refused = await ready();
  try {
    const a = world(lost, (p) => (p.endsWith("_publish") ? "socket closed" : undefined));
    await publishNext(a.d, "u");
    assert.deepEqual(await state(lost), ["published", "https://t/1", null]);
    const b = world(refused, (p) => (p.endsWith("_publish") ? "refused" : undefined));
    await publishNext(b.d, "u");
    assert.deepEqual(await state(refused), ["failed", null, "refused"]);
    assert.equal(b.calls.filter((c) => c[0].endsWith("_publish")).length, 1);
    assert.equal(await publishNext(b.d, "u"), null);
  } finally { lost.end(); refused.end(); }
});

test("threads: a publisher that died leaves a post only a person can settle", async () => {
  const s = await ready();
  try {
    assert.equal((await s.call("POST", "/api/agent/threads/claim", {})).b.post.n, 1);
    s.set("2026-12-30T16:20");
    assert.equal((await s.call("POST", "/api/agent/threads/claim", {})).b.post, null);
    assert.equal((await state(s))[0], "failed");
  } finally { s.end(); }
});
