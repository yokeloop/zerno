import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { addEvent, emptyPost, listPostDirs, readPost, writePost, type Post } from "../src/post.ts";
import { zonedToUtc } from "../src/schedule.ts";
import { cleanTag, firstDay, planDates, postText, problems } from "../src/site/compose.ts";
import { NO_EDIT } from "../src/site/edit.ts";
import { publishedHere, runQueue, type QueueDeps } from "../src/site/queue.ts";
import { createSite } from "../src/site/server.ts";
import { Store, type FrameIn } from "../src/site/store.ts";
import { asOwner, owner } from "./login.ts";

const fetch = asOwner;

const AT = new Date("2026-12-22T06:00:00Z"); // 13:00 in Bangkok
const NOW = AT.toISOString();
const frame = (id: number): FrameIn => ({ id, captured: "2026-12-05T10:00:00", file: `2026-12-05/DSCF${id}.RAF`, place: "Пхукет", note: "", group: null, w: 1600, h: 1067, v: "abc", flag: 1, stars: 0 });
const ids = (from: number) => Array.from({ length: 10 }, (_, i) => from + i);
const draft = (name: string, from: number) => ({ name, caption: "Paint.", place: "Phuket, Thailand", tags: ["#graffiti"], frames: ids(from) });
const SERIES = { slug: "silent-voice", title: "Silent Voice", idea: "Walls.", pool: ["#graffiti", "#laos"], posts: [draft("One", 1), draft("Two", 11), draft("Three", 21)] };

function fill(s: Store, rendered = true) {
  s.putSelection({ slug: "walls", title: "Walls", note: "", frames: ids(1).concat(ids(11), ids(21), ids(31)).map(frame) }, NOW);
  if (rendered) for (let id = 1; id <= 40; id++) s.markApplied(id, NOW, `rv${id}`, NOW, NO_EDIT);
  s.putSeries(SERIES, NOW);
}
const store = () => {
  const s = new Store(":memory:");
  fill(s);
  return s;
};
const post = (s: Store, n: number) => s.oneSeries("silent-voice", AT).posts[n - 1];
const order = (s: Store, n: number) => post(s, n).frames.map((f) => f.id);

test("compose: the caption, the tags and the days", () => {
  assert.equal(postText("Silent Voice", { n: 3, name: "The market", caption: "Paint.\n", place: "Phuket", tags: ["#a", "#b"] }), "Silent Voice · 03 · The market\n\nPaint.\n\nPhuket\n\n#a #b");
  assert.equal(cleanTag(" #Street Photography! "), "#streetphotography");
  assert.equal(cleanTag("#!"), null);
  assert.equal(firstDay(AT), "2026-12-22");
  assert.equal(firstDay(new Date("2026-12-22T09:20:00Z")), "2026-12-23", "16:20 in Bangkok is over");
  const d = (date: string | null, state: "draft" | "queued" = "draft") => ({ state, date });
  assert.deepEqual(planDates([d(null), d(null)], ["2026-12-23"], AT), ["2026-12-24", "2026-12-25"], "a taken day is skipped");
  assert.deepEqual(planDates([d(null), d("2026-12-30"), d(null)], [], AT), ["2026-12-23", "2026-12-30", "2026-12-31"]);
  assert.deepEqual(planDates([d("2026-12-01")], [], AT), ["2026-12-23"], "a day that is over is planned again");
});

test("store: the order the photographer set stays, a change takes the approval back", () => {
  const s = store();
  const turned = ids(1).reverse();
  s.changePost("silent-voice", 1, { frames: turned }, NOW);
  assert.deepEqual(order(s, 1), turned);
  assert.throws(() => s.changePost("silent-voice", 1, { frames: ids(2) }, NOW), /changed meanwhile/);

  let p = post(s, 1);
  assert.throws(() => s.approve("silent-voice", 1, p.rev - 1, p.plan, AT), /changed meanwhile/);
  assert.throws(() => s.approve("silent-voice", 1, p.rev, "2026-12-21", AT), /is over/);
  s.approve("silent-voice", 1, p.rev, p.plan, AT);
  assert.deepEqual([post(s, 1).state, post(s, 1).date], ["approved", "2026-12-23"]);
  s.approve("silent-voice", 2, post(s, 2).rev, "2026-12-23", AT);
  assert.deepEqual([post(s, 2).state, post(s, 2).date], ["approved", "2026-12-23"], "a day takes several posts");
  s.unapprove("silent-voice", 2);
  assert.throws(() => s.approve("silent-voice", 1, p.rev, "2026-12-24", AT), /already approved for 2026-12-23/, "a stale page does not move the day");

  s.changePost("silent-voice", 1, { caption: post(s, 1).caption }, NOW);
  assert.equal(post(s, 1).state, "approved", "saving the same text is no change");
  s.changePost("silent-voice", 1, { tags: ["Laos", "#laos", "street art"] }, NOW, "agent");
  assert.deepEqual([post(s, 1).state, post(s, 1).tags], ["draft", ["#laos", "#streetart"]]);
  assert.deepEqual(order(s, 1), turned, "the agent's texts leave the order");
  assert.throws(() => s.putSeries(SERIES, NOW), /photographer has worked on it/);
});

test("store: a new draft goes to the end of a series the photographer works on and touches nothing else", () => {
  const s = store();
  s.approve("silent-voice", 1, post(s, 1).rev, post(s, 1).plan, AT);
  const now = () => JSON.stringify([1, 2, 3].map((n) => ({ ...post(s, n), plan: "" }))), was = now();
  s.addPosts("silent-voice", [draft("Four", 31)]);
  assert.deepEqual([post(s, 4).name, post(s, 4).state, order(s, 4)], ["Four", "draft", ids(31)]);
  assert.equal(now(), was);
  assert.throws(() => s.addPosts("silent-voice", [draft("Five", 31)]), /already in silent-voice 4/);
  assert.throws(() => s.addPosts("nothing", [draft("Five", 31)]), /no series/);
});

test("store: a replaced frame keeps its place and the day, the approval is gone", () => {
  const s = store();
  s.changePost("silent-voice", 1, { time: "19:00" }, NOW);
  s.approve("silent-voice", 1, post(s, 1).rev, "2026-12-29", AT, "19:00");
  s.replaceFrame("silent-voice", 1, 5, 31);
  assert.deepEqual(order(s, 1), [1, 2, 3, 4, 31, 6, 7, 8, 9, 10]);
  assert.deepEqual([post(s, 1).state, post(s, 1).date, post(s, 1).time], ["draft", "2026-12-29", "19:00"]);
  assert.throws(() => s.replaceFrame("silent-voice", 1, 1, 11), /already in silent-voice 2/);
  assert.throws(() => s.replaceFrame("silent-voice", 1, 5, 32), /no frame 5/);
});

test("store: the photographer's time is approved with the day, both stay with the place in the series", () => {
  const s = store();
  assert.equal(post(s, 1).time, "16:20");
  assert.throws(() => s.changePost("silent-voice", 1, { time: "18:35" }, NOW), /ten minutes/);
  s.changePost("silent-voice", 1, { date: "2026-12-22", time: "12:50" }, NOW);
  assert.equal(post(s, 1).plan, "2026-12-23", "12:50 is over at 13:00: planned again");
  assert.throws(() => s.approve("silent-voice", 1, post(s, 1).rev, "2026-12-22", AT, "12:50"), /is over/);
  s.changePost("silent-voice", 1, { time: "13:10" }, NOW);
  assert.equal(post(s, 1).plan, "2026-12-22");
  assert.throws(() => s.approve("silent-voice", 1, post(s, 1).rev, "2026-12-22", AT, "16:20"), /time has changed/);
  s.movePost("silent-voice", 2, 1, NOW);
  assert.deepEqual([post(s, 1).name, post(s, 1).time, post(s, 2).time], ["Two", "13:10", "16:20"]);
  s.approve("silent-voice", 1, post(s, 1).rev, "2026-12-22", AT, "13:10");
  assert.equal(post(s, 1).state, "approved");
  s.changePost("silent-voice", 1, { time: "20:00" }, NOW);
  assert.equal(post(s, 1).state, "draft", "another time needs another approval");
});

test("store: an edit of a frame takes the approval back and blocks the next one until it is rendered", () => {
  const s = store();
  const p = post(s, 1);
  s.approve("silent-voice", 1, p.rev, p.plan, AT);
  s.saveEdit(4, { ...NO_EDIT, exposure: 0.5 }, NOW);
  assert.equal(post(s, 1).state, "draft");
  assert.match(problems("Silent Voice", post(s, 1)).join(), /frame 4 has an edit/);
  assert.throws(() => s.approve("silent-voice", 1, post(s, 1).rev, p.plan, AT), /not rendered yet/);
});

test("store: what keeps a post from approval", () => {
  const s = store();
  s.changePost("silent-voice", 1, { tags: [] }, NOW);
  assert.match(problems("Silent Voice", post(s, 1)).join(), /no hashtags/);
  s.changePost("silent-voice", 1, { tags: ["a", "b", "c", "d", "e"], caption: "With #six" }, NOW);
  assert.match(problems("Silent Voice", post(s, 1)).join(), /6 hashtags/);
  const bare = new Store(":memory:");
  fill(bare, false);
  assert.match(problems("x", post(bare, 1)).join(), /no render/);
});

test("store: frames trade places between posts, posts move, a queued post is locked", () => {
  const s = store();
  s.swapFrames("silent-voice", { n: 1, id: 1 }, { n: 2, id: 15 }, NOW);
  assert.deepEqual(order(s, 1), [15, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(order(s, 2), [11, 12, 13, 14, 1, 16, 17, 18, 19, 20]);
  assert.throws(() => s.swapFrames("silent-voice", { n: 1, id: 1 }, { n: 2, id: 11 }, NOW), /moved meanwhile/);

  s.movePost("silent-voice", 3, 1, NOW);
  assert.deepEqual([1, 2, 3].map((n) => post(s, n).name), ["Three", "One", "Two"]);

  const p = post(s, 1);
  s.approve("silent-voice", 1, p.rev, p.plan, AT);
  assert.throws(() => s.settle("silent-voice", 1, { state: "queued", rev: p.rev - 1, dir: "033-x" }), /not approved as it was read/);
  s.settle("silent-voice", 1, { state: "queued", rev: p.rev, dir: "033-silent-voice-01" });
  assert.throws(() => s.changePost("silent-voice", 1, { name: "x" }, NOW), /take it off first/);
  assert.throws(() => s.movePost("silent-voice", 1, 2, NOW), /take it off first/);
  assert.throws(() => s.movePost("silent-voice", 3, 1, NOW), /take it off first/);
  assert.deepEqual([1, 2, 3].map((n) => post(s, n).name), ["Three", "One", "Two"], "a refused move changes nothing");
  s.movePost("silent-voice", 3, 2, NOW);
  assert.deepEqual([1, 2, 3].map((n) => post(s, n).name), ["Three", "Two", "One"]);
  s.askOff("silent-voice", 1, true);
  assert.equal(post(s, 1).off, true);
  s.settle("silent-voice", 1, { state: "draft" });
  assert.deepEqual([post(s, 1).state, post(s, 1).off, post(s, 1).dir], ["draft", false, "033-silent-voice-01"]);
});

test("store: a frame is in one post only and every post has ten", () => {
  const s = store();
  const other = { ...SERIES, slug: "other", posts: [draft("X", 31)] };
  s.putSeries(other, NOW);
  assert.throws(() => s.putSeries({ ...other, slug: "third", posts: [draft("Y", 5)] }, NOW), /already in/);
  assert.throws(() => s.putSeries({ ...other, posts: [{ ...draft("X", 31), frames: [31] }] }, NOW), /1 frames/);
  assert.deepEqual(s.allSeries(AT).flatMap((x) => x.posts.map((p) => p.plan)), ["2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26"], "a post without a date gets a day of its own over all series");
});

test("server: the photographer writes without a token, the agent's routes need it", async () => {
  const data = mkdtempSync(join(tmpdir(), "zerno-series-"));
  owner(data, "secret", AT.getTime());
  const { server, store } = createSite({ data, token: "secret", now: () => AT });
  fill(store);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const send = (method: string, path: string, body: object, auth = false) => fetch(url + path, { method, body: JSON.stringify(body), headers: auth ? { authorization: "Bearer secret" } : {} });
  try {
    assert.equal((await send("PUT", "/api/agent/series/silent-voice", SERIES)).status, 401);
    assert.equal((await send("PUT", "/api/agent/series/silent-voice", SERIES, true)).status, 200);
    let r = await send("PUT", "/api/series/silent-voice/1", { frames: ids(1).reverse() });
    let got = (await r.json()) as any;
    assert.equal(got.posts[0].frames[0].id, 10);
    assert.equal((await send("PUT", "/api/agent/series/silent-voice", SERIES, true)).status, 409, "the agent's draft never lands over the photographer's order");
    r = await send("PUT", "/api/agent/series/silent-voice/1", { caption: "New.", frames: ids(1), date: "2027-01-01" }, true);
    got = await r.json();
    assert.deepEqual([got.posts[0].caption, got.posts[0].frames[0].id, got.posts[0].date], ["New.", 10, null]);
    r = await send("POST", "/api/series/silent-voice/1/approve", { rev: got.posts[0].rev, date: got.posts[0].plan });
    assert.equal(((await r.json()) as any).posts[0].state, "approved");
    assert.equal((await send("POST", "/api/series/silent-voice/2/approve", { rev: 9, date: "2026-12-23" })).status, 409);
    assert.equal((await send("PUT", "/api/series/nope/1", {})).status, 404);
    assert.equal((await send("PUT", "/api/agent/published", [{ number: "032", title: "S", date: "2026-12-12", permalink: null }], true)).status, 200);
    const all = (await (await fetch(`${url}/api/series`)).json()) as any;
    assert.deepEqual([all.series.length, all.published[0].number], [1, "032"]);
    // a selection out as a page of its own keeps its first day and stands with the published ones
    const slug = ((await (await fetch(`${url}/api/selections`)).json()) as any).at(0)?.slug;
    const page = { title: "P", url: "https://moments.test/family", locked: true, date: "2026-12-24", photos: 3 };
    assert.equal((await send("PUT", "/api/agent/pages/nope", page, true)).status, 409);
    assert.equal((await send("PUT", `/api/agent/pages/${slug}`, { ...page, url: "javascript:alert(1)" }, true)).status, 400);
    assert.equal((await send("PUT", `/api/agent/pages/${slug}`, page, true)).status, 200);
    assert.equal((await send("PUT", `/api/agent/pages/${slug}`, { ...page, title: "P2", date: "2027-01-05" }, true)).status, 200);
    const out = ((await (await fetch(`${url}/api/series`)).json()) as any).pages;
    assert.deepEqual([out.length, out[0].title, out[0].date, out[0].locked, Array.isArray(out[0].covers)], [1, "P2", "2026-12-24", true, true]);
    assert.deepEqual(((await (await fetch(`${url}/api/selections`)).json()) as any)[0].page, { url: page.url, locked: true, date: "2026-12-24" });
    assert.equal((await send("DELETE", `/api/agent/pages/${slug}`, {}, true)).status, 200);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
});

function queue(s: Store) {
  const root = mkdtempSync(join(tmpdir(), "zerno-posts-"));
  const cache = mkdtempSync(join(tmpdir(), "zerno-cache-"));
  for (let id = 1; id <= 40; id++) {
    writeFileSync(join(cache, `${id}-export.jpg`), `big ${id}`);
    writeFileSync(join(cache, `${id}-r.jpg`), `small ${id}`);
    s.markApplied(id, NOW, createHash("sha1").update(`small ${id}`).digest("hex").slice(0, 10), NOW, NO_EDIT);
  }
  mkdirSync(join(root, "032-old-01"));
  writePost(join(root, "032-old-01"), { ...emptyPost("032", "old-01", "old"), status: "published" });
  const bucket = new Map<string, Post>();
  const said: string[] = [], calls: string[] = [];
  const step = (name: string, to: Partial<Post> | ((d: string) => Partial<Post>)) => async (dir: string, date?: string) => {
    const p = { ...readPost(dir), ...(typeof to === "function" ? to(date!) : to) } as Post;
    addEvent(p, name);
    writePost(dir, p);
    bucket.set(dir.slice(root.length + 1), p);
    calls.push(`${name} ${dir.slice(root.length + 1)}${date ? ` ${date}` : ""}`);
  };
  const deps: QueueDeps = {
    root, cache, series: async () => s.allSeries(AT), settle: async (slug, n, to) => s.settle(slug, n, to),
    bucket: async () => [...bucket].map(([dir, post]) => ({ dir, post })),
    exec: (_cmd, args) => writeFileSync(args.at(-1)!, readFileSync(args[0])),
    render: (id, out) => writeFileSync(out, `again ${id}`),
    upload: step("upload", {}), approve: step("approve", { status: "approved" }),
    schedule: (dir, d, time) => step("schedule", { status: "queued", publish_at: zonedToUtc(d, time) })(dir, `${d} ${time}`),
    unschedule: step("unschedule", { status: "approved", publish_at: null }),
    pull: async () => {}, out: (l) => said.push(l),
  };
  return { root, cache, bucket, deps, said, calls };
}

test("queue: only the approved post goes, in the photographer's order and on the approved day", async () => {
  const s = store();
  const q = queue(s);
  assert.equal(await runQueue(q.deps), true);
  assert.deepEqual(q.calls, [], "drafts are left alone");

  s.changePost("silent-voice", 2, { frames: ids(11).reverse() }, NOW);
  s.changePost("silent-voice", 2, { time: "19:30" }, NOW);
  s.approve("silent-voice", 2, post(s, 2).rev, "2026-12-29", AT);
  assert.equal(await runQueue(q.deps), true);
  const name = "033-silent-voice-02";
  assert.deepEqual(q.calls, [`upload ${name}`, `approve ${name}`, `schedule ${name} 2026-12-29 19:30`]);
  const p = readPost(join(q.root, name));
  assert.equal(p.publish_at, "2026-12-29T12:30:00Z");
  assert.deepEqual(p.frames.map((f) => Number(f.split("-")[1])), ids(11).reverse());
  assert.equal(readFileSync(join(q.root, name, p.frames[0]), "utf8"), "big 20");
  assert.equal(readFileSync(join(q.root, name, "caption.txt"), "utf8"), "Silent Voice · 02 · Two\n\nPaint.\n\nPhuket, Thailand\n\n#graffiti\n");
  assert.deepEqual([post(s, 2).state, post(s, 2).dir], ["queued", name]);

  await runQueue(q.deps);
  assert.equal(q.calls.length, 3, "a second run does nothing");
  q.bucket.set(name, { ...p, status: "published", instagram: { media_id: "1", permalink: "https://i/p/1", container_id: null, children: [], published_at: NOW } });
  await runQueue(q.deps);
  assert.deepEqual([post(s, 2).state, post(s, 2).permalink], ["published", "https://i/p/1"]);
});

test("queue: taken off, changed and approved again, the same folder carries the new version", async () => {
  const s = store();
  const q = queue(s);
  s.approve("silent-voice", 1, post(s, 1).rev, "2026-12-23", AT);
  await runQueue(q.deps);
  s.askOff("silent-voice", 1, true);
  await runQueue(q.deps);
  assert.equal(post(s, 1).state, "draft");
  s.swapFrames("silent-voice", { n: 1, id: 1 }, { n: 3, id: 21 }, NOW);
  s.approve("silent-voice", 1, post(s, 1).rev, "2026-12-24", AT);
  await runQueue(q.deps);
  assert.deepEqual(listPostDirs(q.root), ["032-old-01", "033-silent-voice-01"]);
  const p = readPost(join(q.root, "033-silent-voice-01"));
  assert.deepEqual([p.status, p.frames.length, p.frames[0].startsWith("01-21-")], ["queued", 10, true]);
  assert.ok(p.frames.every((f) => existsSync(join(q.root, "033-silent-voice-01", f))));
});

test("queue: a post that missed its time is a draft again on the site", async () => {
  const s = store();
  const q = queue(s);
  s.approve("silent-voice", 1, post(s, 1).rev, "2026-12-23", AT);
  await runQueue(q.deps);
  const there = q.bucket.get(post(s, 1).dir!)!;
  there.status = "approved";
  there.history.push({ at: "2026-12-23T10:30:00Z", event: "missed" });
  await runQueue(q.deps);
  assert.equal(post(s, 1).state, "draft");
  assert.match(q.said.at(-1)!, /did not go out \(missed\)/);
});

test("queue: a run that stopped before the site heard of it is finished, a day another post holds is shared, a lost render is told", async () => {
  const s = store();
  const q = queue(s);
  s.approve("silent-voice", 1, post(s, 1).rev, "2026-12-23", AT);
  const settle = q.deps.settle;
  assert.equal(await runQueue({ ...q.deps, settle: async () => { throw new Error("site is away"); } }), false);
  assert.equal(post(s, 1).state, "approved");
  await runQueue({ ...q.deps, settle });
  assert.equal(q.calls.length, 3, "nothing is uploaded twice");
  assert.equal(post(s, 1).state, "queued");

  s.approve("silent-voice", 2, post(s, 2).rev, "2026-12-28", AT);
  q.bucket.set("040-other", { ...emptyPost("040", "other", null), status: "queued", publish_at: zonedToUtc("2026-12-28", "16:20") });
  writeFileSync(join(q.cache, "11-r.jpg"), "a newer render");
  assert.equal(await runQueue(q.deps), true);
  const p = readPost(join(q.root, "034-silent-voice-02"));
  assert.equal(readFileSync(join(q.root, "034-silent-voice-02", p.frames[0]), "utf8"), "again 11");
});

test("queue: published posts for the site's grid", () => {
  const q = queue(store());
  const dir = join(q.root, "032-old-01");
  writeFileSync(join(dir, "01-5.jpg"), "x");
  writeFileSync(join(dir, "caption.txt"), "Spectrum · 15 · White\n\nA line\n");
  writePost(dir, { ...readPost(dir), frames: ["01-5.jpg"], instagram: { media_id: "1", permalink: "https://i/p/9", container_id: null, children: [], published_at: "2026-12-12T09:21:30Z" } });
  const r = publishedHere(q.root, q.cache, q.deps.exec);
  assert.deepEqual(r.list, [{ number: "032", title: "Spectrum · 15 · White", date: "2026-12-12", permalink: "https://i/p/9" }]);
  assert.deepEqual(r.covers, [join(q.cache, "p032-s.jpg")]);
});
