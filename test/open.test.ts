// The open page: what of a series is shown, in which order, and what the server gives by its own name.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { albumOfSeries, homeOf, stripOf, townsOf, type OpenAlbum, type OpenStory } from "../src/moments/open.ts";
import { createMoments } from "../src/moments/server.ts";

const f = (id: number, flag = 1, rv: string | null = `r${id}`): any => ({ id, flag, rv, captured: `2026-11-0${(id % 9) + 1}T10:00:00`, file: "", place: "", v: "", edit_state: null });
const post = (n: number, ids: number[], permalink: string | null = null): any => ({ n, name: `P${n}`, caption: `c${n}\n`, place: "Old Town, Phuket, Thailand", tags: [], frames: ids.map((i) => f(i)), permalink, state: permalink ? "published" : "queued", date: "2026-12-24" });
const series = (posts: any[]): any => ({ slug: "s", title: "S", idea: "idea", pool: [], posts });
const size = () => ({ w: 4, h: 5 });

test("a series: posts as chapters in the photographer's order, then the picks no post took; rejected ones stay out", () => {
  const { album, copies, left } = albumOfSeries(series([post(1, [3, 1], "https://i/1"), post(2, [2])]), [f(1), f(2), f(3), f(4), f(5, -1), f(6, 0), f(7, 1, null), f(8)], { slug: "s", without: [8] }, size);
  assert.deepEqual(album.photos.map((p) => p.file), ["3-r3.jpg", "1-r1.jpg", "2-r2.jpg", "4-r4.jpg"]);
  assert.deepEqual(album.chapters.map((c) => [c.n, c.text, c.count, c.url]), [[1, "c1", 2, "https://i/1"], [2, "c2", 1, undefined]]);
  assert.deepEqual([left, album.place, album.post], [[7], "Phuket", undefined]);
  assert.equal(copies[0].source, "1-r-r1.jpg");
});

test("a series of one post is one run by the day, with the wide frames named for it", () => {
  const { album } = albumOfSeries(series([post(1, [3, 1])]), [f(1), f(2), f(3), f(5, -1)], { slug: "s", also: [5] }, size);
  assert.deepEqual(album.photos.map((p) => p.file.split("-")[0]), ["1", "2", "3", "5"]);
  assert.deepEqual([album.chapters, album.post], [[], ""]);
});

test("towns, the strip and the latest posts of the home page", () => {
  assert.equal(townsOf(["Bali, Indonesia · Bangkok, Thailand", "Phuket and Chiang Mai, Thailand", "Phuket Old Town, Thailand"]), "Bali, Bangkok, Phuket, Chiang Mai");
  const a: OpenAlbum = { title: "S", lead: "", place: "Phuket", from: "2026-11-01", to: "2026-11-02", chapters: [{ n: 1, name: "One", text: "", count: 1 }, { n: 2, name: "Two", text: "", count: 2 }], photos: ["a", "b", "c", "w"].map((x) => ({ file: `${x}-1.jpg`, w: x === "w" ? 12 : 4, h: 5, taken: "2026-11-01" })) };
  assert.deepEqual(stripOf(a).map((p) => p.file[0]), ["a", "b", "c", "w"]);
  const story: OpenStory = { name: "N", about: ["x"], links: [], wide: { slug: "s", photo: "w" }, series: [{ slug: "s" }] };
  const h = homeOf(story, new Map([["s", a]]), [{ slug: "s", n: 1, date: "2026-12-22" }, { slug: "s", n: 2, date: "2026-12-23" }]);
  assert.deepEqual(h.latest.map((p) => [p.name, p.cover.file]), [["Two", "b-1.jpg"], ["One", "a-1.jpg"]]);
  assert.equal(h.wide?.photo.file, "w-1.jpg");
});

test("the server: the open page by its own name only, the albums behind a password are not there and the other way round", async () => {
  const data = mkdtempSync(join(tmpdir(), "zerno-open-")), page = join(data, "page");
  mkdirSync(join(data, "_open/s/m"), { recursive: true });
  mkdirSync(join(data, "family/s"), { recursive: true });
  mkdirSync(page);
  for (const n of ["open", "home", "login", "album"]) writeFileSync(join(page, `${n}.html`), `<title>${n}</title><!--card-->`);
  writeFileSync(join(data, "_open/open.json"), JSON.stringify({ name: "Ivan <b>", about: ["A dev."], links: [{ url: "https://i/" }], series: [{ slug: "s", title: "S" }] }));
  writeFileSync(join(data, "_open/s/album.json"), JSON.stringify({ title: "S & Co", lead: "Lead.", place: "Phuket" }));
  writeFileSync(join(data, "_open/s/m/1-a.jpg"), "J");
  writeFileSync(join(data, "family/album.json"), JSON.stringify({ title: "F" }));
  const server = createMoments({ data, page, secret: "x".repeat(32), openHost: "open.test" });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;
  const by = (host: string, path: string, method = "GET") => new Promise<{ code: number; body: string; head: any }>((ok) => request({ port, path, method, headers: { host } }, (r) => { let b = ""; r.on("data", (c) => (b += c)).on("end", () => ok({ code: r.statusCode!, body: b, head: r.headers })); }).end());
  try {
    const home = await by("open.test", "/");
    assert.equal(home.code, 200);
    assert.match(home.body, /<title>Ivan &#60;b&#62;, photographs<\/title>/);
    assert.equal(home.head["x-robots-tag"], "all");
    assert.match((await by("open.test", "/s")).body, /S &#38; Co/);
    assert.match((await by("open.test", "/sitemap.xml")).body, /https:\/\/open\.test\/s</);
    assert.equal((await by("open.test", "/s/m/1-a.jpg")).body, "J");
    for (const p of ["/family", "/family/album.json", "/_open/open.json", "/s/full/1-a.jpg", "/s/m/..%2f..%2fopen.json", "/s/full.zip", "/nothing"]) assert.equal((await by("open.test", p)).code, 404, p);
    assert.equal((await by("open.test", "/s", "POST")).code, 405);
    for (const p of ["/_open/open.json", "/open.json", "/s/m/1-a.jpg", "/_open/s/album.json"]) assert.notEqual((await by("moments.test", p)).code, 200, p);
    assert.equal((await by("moments.test", "/")).body, "<title>home</title>");
    assert.match((await by("moments.test", "/robots.txt")).body, /Disallow: \//);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
});
