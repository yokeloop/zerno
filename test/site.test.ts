import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { buildSelection, checkRequest, pull, rotateArgs, sitePicks, type CatalogFrame } from "../src/site/client.ts";
import { createSite } from "../src/site/server.ts";
import { Store, type FrameIn } from "../src/site/store.ts";
import { listPicks } from "../src/series/picks.ts";
import type { SeriesDeps } from "../src/series/deps.ts";
import type { CatalogRow } from "../src/series/catalog.ts";

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
const NOW = "2026-12-21T12:00:00Z";

const frame = (id: number, over: Partial<FrameIn> = {}): FrameIn => ({
  id, captured: `2026-12-0${id % 9}T10:00:00`, file: `2026-12-01/DSCF${id}.RAF`, place: "Пхукет", note: "", group: null,
  w: 1600, h: 1067, v: "abc", flag: 0, stars: 0, ...over,
});

test("store: the catalog seeds a decision, the site's decision wins and stays across pushes", () => {
  const s = new Store(":memory:");
  s.putSelection({ slug: "walls", title: "Walls", note: "", frames: [frame(1, { flag: 1, stars: 3 }), frame(2)] }, NOW);
  let sel = s.selection("walls")!;
  assert.deepEqual(sel.frames.map((f) => [f.id, f.flag, f.stars, f.decided]), [[1, 1, 3, null], [2, 0, 0, null]]);
  assert.equal(s.decisions().length, 0, "seeded decisions are not the photographer's");

  s.decide(1, { flag: -1 }, "2026-12-21T12:01:00Z");
  s.decide(2, { stars: 4 }, "2026-12-21T12:02:00Z");
  s.putSelection({ slug: "walls", title: "Walls again", note: "", frames: [frame(2), frame(1, { flag: 1, stars: 5 })] }, "2026-12-22T00:00:00Z");
  sel = s.selection("walls")!;
  assert.equal(sel.summary.title, "Walls again");
  assert.equal(sel.summary.created, NOW, "created stays");
  assert.deepEqual(sel.frames.map((f) => [f.id, f.flag, f.stars]), [[2, 0, 4], [1, -1, 3]]);
  assert.deepEqual(s.decisions().map((d) => [d.id, d.flag, d.stars]), [[1, -1, 3], [2, 0, 4]]);
  assert.deepEqual(s.selections().map((x) => [x.slug, x.frames, x.picked, x.rejected, x.decided]), [["walls", 2, 0, 1, 2]]);
});

test("store: decisions are checked and only for frames on the site", () => {
  const s = new Store(":memory:");
  s.putSelection({ slug: "a", title: "A", note: "", frames: [frame(1)] }, NOW);
  assert.throws(() => s.decide(9, { flag: 1 }, NOW), /in no selection/);
  assert.throws(() => s.decide(1, { flag: 2 }, NOW), /flag/);
  assert.throws(() => s.decide(1, { stars: 6 }, NOW), /stars/);
  assert.throws(() => s.putSelection({ slug: "Bad Slug", title: "x", note: "", frames: [] }, NOW), /slug/);
  assert.equal(s.deleteSelection("a"), true);
  assert.equal(s.selection("a"), null);
});

async function startSite() {
  const data = mkdtempSync(join(tmpdir(), "zerno-site-"));
  const { server, store } = createSite({ data, token: "secret", now: () => new Date(NOW) });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { url, data, store, close: () => new Promise<void>((r) => server.close(() => r())) };
}

test("server: agent writes need the token, a selection needs its images, the page and decisions work", async () => {
  const site = await startSite();
  try {
    const auth = { authorization: "Bearer secret" };
    assert.equal((await fetch(`${site.url}/api/agent/images`)).status, 401);
    assert.equal((await fetch(`${site.url}/api/agent/img/5-s.jpg`, { method: "PUT", headers: auth, body: "nope" })).status, 400);
    assert.equal((await fetch(`${site.url}/api/agent/img/x.jpg`, { method: "PUT", headers: auth, body: JPEG })).status, 400);

    const sel = { slug: "walls", title: "Walls", note: "", frames: [frame(5)] };
    let r = await fetch(`${site.url}/api/agent/selections/walls`, { method: "PUT", headers: auth, body: JSON.stringify(sel) });
    assert.equal(r.status, 409);
    for (const n of ["5-s.jpg", "5-m.jpg"]) assert.equal((await fetch(`${site.url}/api/agent/img/${n}`, { method: "PUT", headers: auth, body: JPEG })).status, 200);
    assert.deepEqual(await (await fetch(`${site.url}/api/agent/images`, { headers: auth })).json(), { "5-m.jpg": JPEG.length, "5-s.jpg": JPEG.length });
    r = await fetch(`${site.url}/api/agent/selections/walls`, { method: "PUT", headers: auth, body: JSON.stringify(sel) });
    assert.equal(r.status, 200);

    assert.match(await (await fetch(`${site.url}/s/walls`)).text(), /<title>zerno<\/title>/);
    const img = await fetch(`${site.url}/img/5-m.jpg`);
    assert.equal(img.headers.get("content-type"), "image/jpeg");
    assert.deepEqual(Buffer.from(await img.arrayBuffer()), JPEG);
    assert.equal((await fetch(`${site.url}/img/..%2Fsite.db`)).status, 404);

    r = await fetch(`${site.url}/api/decision`, { method: "POST", body: JSON.stringify({ id: 5, flag: 1, stars: 2 }) });
    assert.deepEqual(await r.json(), { id: 5, flag: 1, stars: 2, at: NOW, source: "site" });
    assert.equal((await fetch(`${site.url}/api/decision`, { method: "POST", body: "{" })).status, 400);
    const got = await (await fetch(`${site.url}/api/selections/walls`)).json();
    assert.deepEqual(got.frames.map((f: any) => [f.id, f.flag, f.stars]), [[5, 1, 2]]);

    const mirror = join(site.data, "mirror.json");
    const m = await pull({ url: site.url, token: "secret" }, { path: mirror, now: new Date(NOW) });
    assert.deepEqual(sitePicks(m), [5]);
    assert.equal(JSON.parse(readFileSync(mirror, "utf8")).decisions[0].source, "site");
  } finally {
    await site.close();
  }
});

test("client: request, orientation and the selection sent", () => {
  assert.throws(() => checkRequest({ slug: "a b", title: "x", frames: [{ id: 1 }] }), /slug/);
  assert.throws(() => checkRequest({ slug: "a", title: "", frames: [{ id: 1 }] }), /title/);
  assert.throws(() => checkRequest({ slug: "a", title: "x", frames: [{ id: 1 }, { id: 1 }] }), /twice/);
  assert.deepEqual(rotateArgs(6), ["-rotate", "90"]);
  assert.deepEqual(rotateArgs(8), ["-rotate", "270"]);
  assert.deepEqual(rotateArgs(1), []);
  const cat = new Map<number, CatalogFrame>([[7, { id: 7, path: "/p/RAW/2026-12-20/DSCF5231.RAF", captured: "2026-12-19T16:25:00", rating: 7, flag: -1, places: ["Пхукет", "озеро"] }]]);
  const sel = buildSelection({ slug: "walls", title: "Walls", frames: [{ id: 7, note: "mural, hard light" }] }, cat, new Map([[7, { w: 1600, h: 1067, v: "v1" }]]));
  assert.deepEqual(sel.frames[0], {
    id: 7, captured: "2026-12-19T16:25:00", file: "2026-12-20/DSCF5231.RAF", place: "Пхукет, озеро", note: "mural, hard light",
    group: null, w: 1600, h: 1067, v: "v1", flag: -1, stars: 5,
  });
});

test("series picks: the site adds picks and its other decisions take catalog picks out", () => {
  const row = (id: number): CatalogRow => ({ id, filename: `F${id}.RAF`, path: `/r/F${id}.RAF`, capturedIso: "2026-12-01T00:00:00" });
  const deps = {
    catalog: { path: "c", list: (f: string[]) => (f[0] === "--flag" ? [row(1), row(2)] : [row(3)]) },
    site: { picked: [2, 4, 9], unpicked: [1], rows: (ids: number[]) => ids.filter((i) => i !== 9).map(row) },
  } as unknown as SeriesDeps;
  assert.deepEqual(listPicks(deps, ["--flag", "pick"]).map((r) => r.id), [2, 4]);
  assert.deepEqual(listPicks(deps, ["--rating", "3"]).map((r) => r.id), [3], "a rating filter ignores the site");
  assert.deepEqual(listPicks({ ...deps, site: undefined }, ["--flag", "pick"]).map((r) => r.id), [1, 2]);
});
