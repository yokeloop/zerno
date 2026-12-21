import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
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
  const dist = mkdtempSync(join(tmpdir(), "zerno-dist-"));
  writeFileSync(join(dist, "index.html"), "<!DOCTYPE html><title>zerno</title>");
  const { server, store } = createSite({ data, token: "secret", now: () => new Date(NOW), static: dist });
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

import { applyEdits, plan, readStart, values, type Start } from "../src/site/apply.ts";
import { checkEdit } from "../src/site/store.ts";

const START: Start = { exposure: 3, contrast: 1.3, chroma: 0.25, orientation: 5, ownGeometry: false, at: NOW };
const EDIT = { turn: 1, angle: -6, crop: { l: 0, t: 0.08, r: 1, b: 0.92 }, exposure: 0.5, contrast: 100, saturation: -100 };

test("edit: checked on the site; a full crop is no crop", () => {
  assert.deepEqual(checkEdit({ ...EDIT, crop: { l: 0, t: 0, r: 1, b: 1 } }).crop, null);
  assert.throws(() => checkEdit({ ...EDIT, turn: 4 }), /turn/);
  assert.throws(() => checkEdit({ ...EDIT, angle: 50 }), /angle/);
  assert.throws(() => checkEdit({ ...EDIT, crop: { l: 0.5, t: 0, r: 0.52, b: 1 } }), /too small/);
  assert.throws(() => checkEdit({ ...EDIT, contrast: 101 }), /contrast/);
});

test("apply: the edit as OmaRAW values over the frame's start", () => {
  const v = values(EDIT, START);
  assert.equal(v.orientation, 3, "a quarter turn clockwise from 5 is 3");
  assert.equal(values({ ...EDIT, turn: 3 }, START).orientation, 0);
  assert.equal(values({ ...EDIT, turn: 0 }, START).orientation, null);
  assert.equal(v.rotation, 6, "OmaRAW turns counterclockwise for a positive angle");
  assert.deepEqual(v.crop, [0, 0.08, 1, 0.92]);
  assert.equal(v.exposure, 3.5);
  assert.equal(v.contrast, 2.6);
  assert.equal(v.chroma, -0.25);
  const ops = plan(EDIT, START, "/tmp/x.jpg", 2400);
  assert.deepEqual(ops.map((o) => [o.op, ...((o.args ?? []) as unknown[]).slice(0, 2)]), [
    ["engine.setParam", "flip", "orientation"], ["engine.setParam", "ashift", "cropmode"], ["engine.setParam", "ashift", "rotation"],
    ["engine.setCrop", 0, 0.08], ["engine.setParam", "exposure", "exposure"], ["engine.setParam", "sigmoid", "middle_grey_contrast"],
    ["engine.setParam", "colorbalancergb", "chroma_global"], ["engine.exportJpeg", "/tmp/x.jpg", 2400],
  ]);
  const light = { turn: 0, angle: 0, crop: null, exposure: 0, contrast: 20, saturation: 0 };
  assert.equal(plan(light, { ...START, ownGeometry: true }, "/x", 1).some((o) => o.op === "engine.setCrop"), false, "the photographer's own crop stays");
  assert.equal(plan(light, START, "/x", 1).some((o) => o.op === "engine.setCrop"), true, "a crop taken back on the site goes back");
});

test("apply: the start is read once, from enabled rows only", () => {
  const inspect = { develop: { crop: { enabled: false, orientation: 6 }, params: [
    { op: "exposure", field: "exposure", value: 3, enabled: true },
    { op: "sigmoid", field: "middle_grey_contrast", value: 1.8, enabled: true },
    { op: "colorbalancergb", field: "chroma_global", value: 0.4, enabled: false },
    { op: "ashift", field: "rotation", value: 2, enabled: true },
  ] } };
  assert.deepEqual(readStart(inspect, NOW), { exposure: 3, contrast: 1.8, chroma: 0, orientation: 6, ownGeometry: true, at: NOW });
});

test("apply: snapshot and start once per frame, the render goes out, a refusal leaves the edit waiting", async () => {
  const dir = mkdtempSync(join(tmpdir(), "zerno-apply-"));
  const calls: string[] = [];
  const starts: Record<string, Start> = {};
  const rows = [
    { id: 1, edit: EDIT, at: "a", state: "pending" as const },
    { id: 2, edit: EDIT, at: "b", state: "pending" as const },
  ];
  const lines: string[] = [];
  const n = await applyEdits({
    pending: async () => rows,
    inspect: (id) => (calls.push(`inspect ${id}`), { develop: { crop: { orientation: 5 }, params: [] } }),
    apply: (id, ops) => {
      calls.push(`apply ${id}`);
      if (id === 2) return { ok: true, results: [{ ok: false, op: "engine.setCrop", error: "no" }] };
      const out = (ops.at(-1)!.args as unknown[])[0] as string;
      writeFileSync(out, "jpeg");
      return { ok: true, results: [] };
    },
    snapshot: (id) => calls.push(`snapshot ${id}`),
    publish: async (row) => (calls.push(`publish ${row.id}`), "rv1"),
    starts,
    saveStarts: () => calls.push("save"),
    dir,
    now: () => new Date(NOW),
    out: (l) => lines.push(l),
  });
  assert.equal(n, 1);
  assert.deepEqual(calls, ["snapshot 1", "inspect 1", "save", "apply 1", "publish 1", "snapshot 2", "inspect 2", "save", "apply 2"]);
  assert.match(lines.join("\n"), /#2: OmaRAW refused engine.setCrop: no — left waiting/);
  assert.deepEqual(Object.keys(starts), ["1", "2"]);
});

test("server: an edit waits until the agent marks the same version applied", async () => {
  const site = await startSite();
  try {
    const auth = { authorization: "Bearer secret" };
    for (const n of ["6-s.jpg", "6-m.jpg"]) await fetch(`${site.url}/api/agent/img/${n}`, { method: "PUT", headers: auth, body: JPEG });
    await fetch(`${site.url}/api/agent/selections/e`, { method: "PUT", headers: auth, body: JSON.stringify({ slug: "e", title: "E", note: "", frames: [frame(6)] }) });
    let r = await fetch(`${site.url}/api/edit/6`, { method: "PUT", body: JSON.stringify({ ...EDIT, turn: 9 }) });
    assert.equal(r.status, 400);
    r = await fetch(`${site.url}/api/edit/6`, { method: "PUT", body: JSON.stringify(EDIT) });
    const saved = await r.json();
    assert.equal(saved.state, "pending");
    const waiting = await (await fetch(`${site.url}/api/agent/edits?state=pending`, { headers: auth })).json();
    assert.deepEqual(waiting.map((e: any) => e.id), [6]);
    r = await fetch(`${site.url}/api/agent/edits/6/applied`, { method: "POST", headers: auth, body: JSON.stringify({ at: saved.at, rv: "r1" }) });
    assert.equal(r.status, 409, "the render must be uploaded first");
    for (const n of ["6-r.jpg", "6-rs.jpg"]) await fetch(`${site.url}/api/agent/img/${n}`, { method: "PUT", headers: auth, body: JPEG });
    r = await fetch(`${site.url}/api/agent/edits/6/applied`, { method: "POST", headers: auth, body: JSON.stringify({ at: "older", rv: "r1" }) });
    assert.deepEqual(await r.json(), { applied: false }, "an older version does not close a newer edit");
    r = await fetch(`${site.url}/api/agent/edits/6/applied`, { method: "POST", headers: auth, body: JSON.stringify({ at: saved.at, rv: "r1" }) });
    assert.deepEqual(await r.json(), { applied: true });
    const f = (await (await fetch(`${site.url}/api/selections/e`)).json()).frames[0];
    assert.deepEqual([f.edit_state, f.rv, f.edit.angle], ["applied", "r1", -6]);
  } finally {
    await site.close();
  }
});

test("server: the built page and its assets", async () => {
  const dist = mkdtempSync(join(tmpdir(), "zerno-dist-"));
  const { mkdirSync } = await import("node:fs");
  mkdirSync(join(dist, "assets"));
  writeFileSync(join(dist, "index.html"), "<!doctype html><title>zerno</title>");
  writeFileSync(join(dist, "assets", "index-x.js"), "console.log(1)");
  const data = mkdtempSync(join(tmpdir(), "zerno-site-"));
  const { server } = createSite({ data, token: "t", static: dist });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    assert.match(await (await fetch(`${url}/s/anything?f=1`)).text(), /<title>zerno/);
    const js = await fetch(`${url}/assets/index-x.js`);
    assert.equal(js.headers.get("content-type"), "text/javascript; charset=utf-8");
    assert.equal((await fetch(`${url}/assets/..%2F..%2Fsite.db`)).status, 404);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
});

test("track: OwnTracks points need the password, only locations are kept", async () => {
  const data = mkdtempSync(join(tmpdir(), "zerno-site-"));
  const { server } = createSite({ data, token: "t", trackToken: "pw", static: data });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const basic = (p: string) => ({ authorization: `Basic ${Buffer.from(`phone:${p}`).toString("base64")}` });
  try {
    const loc = { _type: "location", lat: 7.88, lon: 98.39, tst: 1766300000, acc: 12, tid: "ph" };
    assert.equal((await fetch(`${url}/api/track`, { method: "POST", headers: basic("no"), body: JSON.stringify(loc) })).status, 401);
    let r = await fetch(`${url}/api/track`, { method: "POST", headers: basic("pw"), body: JSON.stringify(loc) });
    assert.deepEqual([r.status, await r.json()], [200, []]);
    await fetch(`${url}/api/track`, { method: "POST", headers: basic("pw"), body: JSON.stringify([{ _type: "card", name: "x" }, { ...loc, tst: 1766303600, lat: 7.9 }, { _type: "location", lat: 200, lon: 0, tst: 1766300001 }]) });
    assert.equal((await fetch(`${url}/api/track`, { method: "POST", headers: basic("pw"), body: "" })).status, 200, "an empty post is fine");
    const pts = await (await fetch(`${url}/api/agent/track?from=1766299999&to=1766400000`, { headers: { authorization: "Bearer t" } })).json();
    assert.deepEqual(pts.map((p: any) => [p.tst, p.lat]), [[1766300000, 7.88], [1766303600, 7.9]]);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
});
