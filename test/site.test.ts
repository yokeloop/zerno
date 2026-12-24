import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { buildSelection, checkRequest, pull, rotateArgs, sitePicks, type CatalogFrame } from "../src/site/client.ts";
import { createSite } from "../src/site/server.ts";
import { families, settingsOf, styles, withSettings } from "../src/site/edit.ts";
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

test("store: a reject belongs to the selection it was made in, stars to the frame", () => {
  const s = new Store(":memory:");
  s.putSelection({ slug: "walls", title: "Walls", note: "", frames: [frame(1), frame(2)] }, NOW);
  s.putSelection({ slug: "walk", title: "Walk", note: "", frames: [frame(1)] }, NOW);
  s.decide(1, { flag: -1 }, NOW, "walls");
  s.decide(1, { stars: 5 }, NOW, "walls");
  const of = (slug: string) => s.selection(slug)!.frames.find((f) => f.id === 1)!;
  assert.deepEqual([of("walls").flag, of("walls").stars], [-1, 5]);
  assert.deepEqual([of("walk").flag, of("walk").stars], [0, 5]);
  assert.deepEqual(s.decisions().map((d) => [d.id, d.flag, d.stars]), [[1, -1, 5]]);
  s.decide(1, { flag: 1 }, NOW, "walk");
  assert.equal(of("walls").flag, -1);
  assert.deepEqual(s.decisions().map((d) => [d.id, d.flag]), [[1, 1]], "picked in one selection is picked for the agent");
  assert.throws(() => s.decide(2, { flag: 1 }, NOW, "walk"), /not in walk/);
  assert.deepEqual(s.selections().map((x) => [x.slug, x.picked, x.rejected]).sort(), [["walk", 1, 0], ["walls", 0, 1]]);
});

test("store: flags of the first site are taken over once by every selection that shows the frame", () => {
  const path = join(mkdtempSync(join(tmpdir(), "zerno-old-")), "site.db");
  const old = new Store(path);
  old.putSelection({ slug: "a", title: "A", note: "", frames: [frame(1)] }, NOW);
  old.putSelection({ slug: "b", title: "B", note: "", frames: [frame(1)] }, NOW);
  old.db.exec("DROP TABLE flags; INSERT INTO decisions (id, flag, stars, at, source) VALUES (1, -1, 3, 'x', 'site')");
  old.close();
  let s = new Store(path);
  assert.deepEqual(["a", "b"].map((x) => s.selection(x)!.frames[0].flag), [-1, -1]);
  s.decide(1, { flag: 0 }, NOW, "b");
  s.close();
  s = new Store(path);
  assert.deepEqual(["a", "b"].map((x) => [s.selection(x)!.frames[0].flag, s.selection(x)!.frames[0].stars]), [[-1, 3], [0, 3]]);
});

async function startSite() {
  const data = mkdtempSync(join(tmpdir(), "zerno-site-"));
  const dist = mkdtempSync(join(tmpdir(), "zerno-dist-"));
  writeFileSync(join(dist, "index.html"), "<!DOCTYPE html><title>zerno</title>");
  owner(data, "secret", Date.parse(NOW));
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

import { checkEdit, curveAt, describe as describeEdit, normalize, NO_EDIT, omarawCurve, toOmaraw } from "../src/site/edit.ts";
import { lookPaths, applyEdits, basePlan, plan, readStart, type Start } from "../src/site/apply.ts";

const START: Start = { exposure: 3, contrast: 1.3, chroma: 0.25, temp: 5000, tint: 0, vibrance: 0, end: 12, orientation: 5, ownGeometry: false, at: NOW };
const OLD_START: Start = { exposure: 3, contrast: 1.3, chroma: 0.25, orientation: 5, ownGeometry: false, at: NOW };
const EDIT = { ...NO_EDIT, turn: 1, angle: -6, crop: { l: 0, t: 0.08, r: 1, b: 0.92 }, exposure: 0.5, contrast: 100, saturation: -100 };
const opsOf = (ops: { op: string; args?: unknown }[]) => ops.map((o) => [o.op, ...((o.args ?? []) as unknown[]).slice(0, 2)]);

test("edit: checked on the site; a full crop is no crop; an old edit gets the new controls at zero", () => {
  assert.deepEqual(checkEdit({ ...EDIT, crop: { l: 0, t: 0, r: 1, b: 1 } }).crop, null);
  assert.throws(() => checkEdit({ ...EDIT, turn: 4 }), /turn/);
  assert.throws(() => checkEdit({ ...EDIT, angle: 50 }), /angle/);
  assert.throws(() => checkEdit({ ...EDIT, crop: { l: 0.5, t: 0, r: 0.52, b: 1 } }), /too small/);
  assert.throws(() => checkEdit({ ...EDIT, contrast: 101 }), /contrast/);
  assert.throws(() => checkEdit({ ...EDIT, look: { key: "lut:x", amount: 100 } }), /look/);
  const old = checkEdit({ turn: 0, angle: 0, crop: null, exposure: 0.3, contrast: 10, saturation: 0 });
  assert.equal(old.highlights, 0);
  assert.equal(old.look, null);
  assert.deepEqual(normalize({ exposure: 1 } as any).grain, 0);
  assert.equal(describeEdit(NO_EDIT, { ...NO_EDIT, exposure: 0.4, look: { key: "fuji:classic chrome", amount: 70 } }), "Filter classic chrome 70, Exposure +0.40");
});

test("edit: the values OmaRAW gets over the frame's start", () => {
  const v = toOmaraw({ ...EDIT, temp: 500, tint: -10, highlights: -100, shadows: 50, clarity: 30, dehaze: 20, vibrance: 40 }, { temp: 5000, tint: 4, contrast: 1.3, chroma: 0.25, vibrance: -0.5 });
  assert.equal(v.temperature, 5500);
  assert.equal(v.tint, -6);
  assert.equal(v.exposure, 0.5);
  assert.equal(v.contrast, 2.6, "contrast doubles at +100");
  assert.equal(v.chroma, -0.25, "saturation moves chroma by 0.5 at most");
  assert.equal(v.vibrance, -0.1);
  assert.equal(v.clarity, 0.3);
  assert.equal(v.dehaze, 0.2);
  assert.equal(v.zones.length, 9);
  assert.ok(v.zones[6] < -0.9 && v.zones[4] > 0.4, "highlights pull the -2 EV zone, shadows lift the -4 EV zone");
});

test("apply: back to the start's history step, then only what the edit moves", () => {
  const ops = plan(EDIT, START, "/tmp/x.jpg", 2400);
  assert.deepEqual(opsOf(ops), [
    ["engine.jumpHistory", 12],
    ["engine.setParam", "flip", "orientation"], ["engine.setParam", "ashift", "cropmode"], ["engine.setParam", "ashift", "rotation"],
    ["engine.setCrop", 0, 0.08], ["engine.setParam", "exposure", "exposure"], ["engine.setParam", "sigmoid", "middle_grey_contrast"],
    ["engine.setParam", "colorbalancergb", "chroma_global"], ["engine.exportJpeg", "/tmp/x.jpg", 2400],
  ]);
  assert.equal((ops[1].args as unknown[])[2], 3, "a quarter turn clockwise from 5 is 3");
  assert.equal((ops[3].args as unknown[])[2], 6, "OmaRAW turns counterclockwise for a positive angle");
  assert.equal((ops[5].args as unknown[])[2], 3.5);
  const light = { ...NO_EDIT, contrast: 20 };
  assert.equal(plan(light, START, "/x", 1).some((o) => o.op === "engine.setCrop"), false, "without geometry the start's geometry stays");
  const look = plan({ ...NO_EDIT, look: { key: "fuji:astia", amount: 80 } }, START, "/x", 1, { "fuji:astia": "/p/astia.cube" });
  assert.deepEqual(opsOf(look).slice(1, 3), [["engine.selectCreativeProfile", "/p/astia.cube"], ["engine.setParam", "omarawprofile", "amount"]]);
  assert.deepEqual(opsOf(plan({ ...NO_EDIT, look: { key: "preset:Спектр · Синий", amount: 100 } }, START, "/x", 1)).slice(0, 2), [["engine.jumpHistory", 12], ["catalog.applyPreset", "Спектр · Синий"]]);
  assert.throws(() => plan({ ...NO_EDIT, look: { key: "fuji:nope", amount: 100 } }, START, "/x", 1, {}), /no film table/);
  const zones = plan({ ...NO_EDIT, shadows: 40 }, START, "/x", 1).filter((o) => (o.args as unknown[])?.[0] === "toneequal");
  assert.equal(zones.length, 9);
});

test("apply: an old start without a history step sets the three values and the geometry, as the first site did", () => {
  const light = { ...NO_EDIT, contrast: 20 };
  assert.equal(plan(light, { ...OLD_START, ownGeometry: true }, "/x", 1).some((o) => o.op === "engine.setCrop"), false, "the photographer's own crop stays");
  assert.equal(plan(light, OLD_START, "/x", 1).some((o) => o.op === "engine.setCrop"), true, "a crop taken back on the site goes back");
  assert.equal(plan(light, OLD_START, "/x", 1).some((o) => o.op === "engine.jumpHistory"), false);
  assert.deepEqual(opsOf(basePlan(START, "/b.jpg", 1600)), [["engine.jumpHistory", 12], ["engine.setParam", "ashift", "rotation"], ["engine.setCrop", 0, 0], ["engine.exportJpeg", "/b.jpg", 1600]]);
  assert.deepEqual(opsOf(basePlan(undefined, "/b.jpg", 1600)).map((o) => o[0]), ["engine.setParam", "engine.setCrop", "engine.exportJpeg"]);
});

test("apply: the start is read once, from enabled rows only", () => {
  const inspect = { develop: { historyEnd: 7, crop: { enabled: false, orientation: 6 }, params: [
    { op: "exposure", field: "exposure", value: 3, enabled: true },
    { op: "sigmoid", field: "middle_grey_contrast", value: 1.8, enabled: true },
    { op: "colorbalancergb", field: "chroma_global", value: 0.4, enabled: false },
    { op: "channelmixerrgb", field: "temperature", value: 4300, enabled: true },
    { op: "ashift", field: "rotation", value: 2, enabled: true },
  ] } };
  const { mixer, ...start } = readStart(inspect, NOW);
  assert.deepEqual([Object.keys(mixer!).length, mixer!.hue_red, mixer!.sat_red], [24, 0, 1], "no equalizer of its own");
  assert.deepEqual(start, { exposure: 3, contrast: 1.8, chroma: 0, temp: 4300, tint: 0, vibrance: 0, end: 7, orientation: 6, ownGeometry: true, at: NOW });
});

test("apply: snapshot and start once per frame, the render goes out, a refusal leaves the edit waiting", async () => {
  const dir = mkdtempSync(join(tmpdir(), "zerno-apply-"));
  const calls: string[] = [];
  const starts: Record<string, Start> = { "3": OLD_START };
  const rows = [
    { id: 1, edit: EDIT, at: "a", state: "pending" as const },
    { id: 2, edit: EDIT, at: "b", state: "pending" as const },
    { id: 3, edit: EDIT, at: "c", state: "pending" as const },
  ];
  const lines: string[] = [];
  const n = await applyEdits({
    pending: async () => rows,
    inspect: (id) => (calls.push(`inspect ${id}`), { develop: { historyEnd: 20 + id, crop: { orientation: 5 }, params: [] } }),
    apply: (id, ops) => {
      calls.push(`apply ${id}`);
      if (id === 2 && ops.at(-1)!.op === "engine.exportJpeg") return { ok: true, results: [{ ok: false, op: "engine.setCrop", error: "no" }] };
      const last = ops.at(-1)!;
      if (last.op === "engine.exportJpeg") writeFileSync((last.args as unknown[])[0] as string, "jpeg");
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
  assert.equal(n, 2);
  assert.deepEqual(calls, [
    "snapshot 1", "inspect 1", "save", "apply 1", "publish 1",
    "snapshot 2", "inspect 2", "save", "apply 2",
    "apply 3", "inspect 3", "save", "apply 3", "publish 3",
  ]);
  assert.match(lines.join("\n"), /#2: OmaRAW refused engine.setCrop: no — left waiting/);
  assert.deepEqual(Object.keys(starts).sort(), ["1", "2", "3"]);
  assert.equal(starts["1"].end, 21);
  assert.equal(starts["3"].end, 23, "an old start learns its history step after the frame is put back to it");
  assert.equal(starts["3"].exposure, 3, "and keeps its values");
});

test("apply: a frame of a family album is rendered once, in full size, and the site's copy is made of it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "zerno-apply-"));
  const exports: unknown[] = [], shrunk: unknown[] = [];
  const big = join(dir, "5-new.jpg");
  const n = await applyEdits({
    pending: async () => [5, 6].map((id) => ({ id, edit: EDIT, at: "a", state: "pending" as const })),
    inspect: () => ({ develop: { historyEnd: 2, crop: { orientation: 0 }, params: [] } }),
    apply: (_, ops) => {
      const [file, edge] = ops.at(-1)!.args as [string, number];
      exports.push([file, edge]);
      writeFileSync(file, "jpeg");
      return { ok: true, results: [] };
    },
    snapshot: () => {},
    publish: async () => "rv",
    full: (id) => (id === 5 ? big : undefined),
    shrink: (from, to, edge) => (shrunk.push([from, to, edge]), writeFileSync(to, "small")),
    starts: {}, saveStarts: () => {}, dir, now: () => new Date(NOW), out: () => {},
  });
  assert.equal(n, 2);
  assert.deepEqual(exports, [[big, 0], [join(dir, "6-export.jpg"), 2400]]);
  assert.deepEqual(shrunk, [[big, join(dir, "5-export.jpg"), 2400]]);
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
    for (const n of ["6-r.jpg", "6-rs.jpg", "6-r-r1.jpg", "6-rs-r1.jpg"]) await fetch(`${site.url}/api/agent/img/${n}`, { method: "PUT", headers: auth, body: JPEG });
    r = await fetch(`${site.url}/api/agent/edits/6/applied`, { method: "POST", headers: auth, body: JSON.stringify({ at: "older", rv: "r1" }) });
    assert.deepEqual(await r.json(), { applied: false }, "an older version does not close a newer edit");
    r = await fetch(`${site.url}/api/agent/edits/6/applied`, { method: "POST", headers: auth, body: JSON.stringify({ at: saved.at, rv: "r1" }) });
    assert.deepEqual(await r.json(), { applied: true });
    const f = (await (await fetch(`${site.url}/api/selections/e`)).json()).frames[0];
    assert.deepEqual([f.edit_state, f.rv, f.edit.angle], ["applied", "r1", -6]);
    // every save is a step; a render is a version
    await fetch(`${site.url}/api/edit/6`, { method: "PUT", body: JSON.stringify({ edit: { ...EDIT, exposure: 1 }, label: "Exposure +1.00" }) });
    await fetch(`${site.url}/api/edit/6`, { method: "PUT", body: JSON.stringify({ edit: { ...EDIT, exposure: 1 }, label: "same again" }) });
    const h = await (await fetch(`${site.url}/api/history/6`)).json();
    assert.deepEqual(h.steps.map((x: any) => x.label), ["Exposure +1.00", "Rotate, Straighten -6.0°, Crop, Saturation −100, Exposure +0.50, Contrast +100"], "newest first; the same edit again is no step");
    assert.deepEqual(h.versions.map((x: any) => [x.rv, x.edit.exposure]), [["r1", 0.5]]);
    assert.equal((await fetch(`${site.url}/img/6-r-r1.jpg`)).status, 200);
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
  owner(data, "t");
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
  owner(data, "t");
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

import { baseKey, shotLine } from "../src/site/base.ts";
import { asOwner, owner } from "./login.ts";

const fetch = asOwner;

test("base: what makes a base copy out of date; the shot in one line", () => {
  assert.equal(baseKey(undefined, 4), "r:4");
  assert.equal(baseKey(START, 9), baseKey(START, 1), "a frame the site edited keeps its base while its start stays");
  assert.notEqual(baseKey(START, 1), baseKey({ ...START, end: 13 }, 1));
  assert.equal(shotLine({ ISO: 500, FocalLength: "23.0 mm", FNumber: 2, ExposureTime: "1/10000", FilmMode: "F2/Classic Negative" }), "ISO 500 · 23 mm · f/2 · 1/10000 s · Classic Negative");
  assert.equal(shotLine({}), null);
});

test("store: going back to a rendered version needs no new render", () => {
  const dir = mkdtempSync(join(tmpdir(), "zerno-store-"));
  const s = new Store(join(dir, "site.db"));
  s.putSelection({ slug: "v", title: "V", note: "", frames: [{ ...frame(8), start: { temp: 5000, tint: 0, contrast: 1.5, chroma: 0, vibrance: 0 }, shot: "ISO 200" }] }, NOW);
  const one = { ...NO_EDIT, exposure: 0.5 };
  const first = s.saveEdit(8, one, "a");
  s.markApplied(8, first.at, "rv1", "b");
  assert.equal(s.saveEdit(8, { ...NO_EDIT, exposure: 1 }, "c").state, "pending");
  const back = s.saveEdit(8, one, "d", "Back to v1");
  assert.equal(back.state, "applied");
  const f = s.selection("v")!.frames[0];
  assert.deepEqual([f.rv, f.edit_state, f.shot, f.start?.temp], ["rv1", "applied", "ISO 200", 5000]);
  assert.deepEqual(s.history(8).steps.map((x) => x.label), ["Back to v1", "Exposure +1.00", "Exposure +0.50"]);
  assert.deepEqual([s.selections()[0].covers?.[0].id, s.selections()[0].covers?.[0].rv, s.selections()[0].covers?.[0].edit?.exposure], [8, "rv1", 0.5], "the card shows the frame as edited");
  s.close();
});

test("store: the agent's screen lists the edits that wait and the ones rendered", () => {
  const dir = mkdtempSync(join(tmpdir(), "zerno-agent-"));
  const s = new Store(join(dir, "site.db"));
  s.putSelection({ slug: "a", title: "A", note: "", frames: [frame(1), frame(2)] }, NOW);
  const one = s.saveEdit(1, { ...NO_EDIT, exposure: 0.2 }, "t1");
  s.saveEdit(2, { ...NO_EDIT, contrast: 10 }, "t2");
  s.markApplied(1, one.at, "rv9", "t3");
  const st = s.agentStatus();
  assert.deepEqual(st.waiting.map((x) => x.id), [2]);
  assert.deepEqual(st.done.map((x) => [x.id, x.rv, x.sel]), [[1, "rv9", "a"]]);
  s.close();
});

test("edit: new tools are left out while they do nothing, and an old edit stays the same text", () => {
  const old = normalize({ exposure: 0.4, shadows: 30 });
  assert.equal(JSON.stringify(checkEdit({ ...old, mixer: { red: [0, 0, 0] }, curve: { m: [[0, 0], [0.5, 0.5], [1, 1]] }, calib: { rh: 0 } })), JSON.stringify(old));
  const e = checkEdit({ ...old, scale: 2, mixer: { blue: [0, 20, 0], red: [5, 0, 0] }, calib: { bs: 10, st: -5 }, curve: { b: [[0, 0.1], [1, 1]] } });
  assert.deepEqual(Object.keys(e.mixer!), ["red", "blue"], "one order, whatever the page sent");
  assert.equal(JSON.stringify(normalize(JSON.parse(JSON.stringify(e)))), JSON.stringify(e));
  assert.equal(describeEdit(old, e), "Red Hue +5, Blue Saturation +20, Blue curve, Shadows Tint −5, Blue Primary Saturation +10");
  assert.throws(() => checkEdit({ ...old, mixer: { pink: [1, 1, 1] } }), /mixer/);
  assert.throws(() => checkEdit({ ...old, curve: { m: [[0.5, 0], [0.4, 1]] } }), /left to right/);
  assert.throws(() => checkEdit({ ...old, calib: { rh: 500 } }), /calib/);
});

test("edit: the curve goes through its points, stays monotone and OmaRAW gets it on its own scale", () => {
  const p: [number, number][] = [[0, 0], [0.25, 0.15], [0.75, 0.85], [1, 1]];
  for (const [x, y] of p) assert.ok(Math.abs(curveAt(p, x) - y) < 1e-9);
  for (let i = 1; i <= 100; i++) assert.ok(curveAt(p, i / 100) >= curveAt(p, (i - 1) / 100));
  const same = omarawCurve({ m: [[0, 0], [1, 1]] }, 1.5);
  assert.equal(same.linked, true);
  assert.ok(same.points[0].every(([x, y]) => Math.abs(x - y) < 1e-3), "a straight line stays straight");
  for (let i = 1; i < same.points[0].length; i++) assert.ok(same.points[0][i][0] > same.points[0][i - 1][0]);
  assert.equal(omarawCurve({ r: p }, 1.5).points.length, 3);
});

test("edit: the wide tone scale only for edits that carry it, and never turns tones over", () => {
  const b = { temp: 5000, tint: 0, contrast: 1.5, chroma: 0, vibrance: 0 };
  assert.deepEqual(toOmaraw(normalize({ shadows: 100 }), b).zones, [0, 0, 0, 0.4, 1, 0.4, 0, 0, 0]);
  for (const k of ["whites", "highlights", "shadows", "blacks"] as const)
    for (const v of [-100, 100]) {
      const z = toOmaraw(normalize({ [k]: v, scale: 2 }), b).zones;
      for (let i = 1; i < 9; i++) assert.ok(z[i] - z[i - 1] > -0.95, `${k} ${v}`);
    }
});

test("apply: the mixer is laid over the start's own equalizer, the curve and the primaries go in", () => {
  const s = { ...OLD_START, end: 9, temp: 5000, tint: 0, vibrance: 0, mixer: { hue_red: 2, sat_red: 1.15, bright_red: 0.95 } } as Start;
  const ops = plan(normalize({ mixer: { red: [10, 20, 0] }, curve: { m: [[0, 0.1], [1, 1]] }, calib: { bh: 50, st: 40 } }), s, "/x", 1);
  const set = (op: string, f: string) => (ops.map((o) => o.args as unknown[]).find((a) => a?.[0] === op && a[1] === f))?.[2];
  assert.deepEqual([set("colorequal", "hue_red"), set("colorequal", "sat_red"), set("colorequal", "hue_blue")], [5, 1.38, undefined]);
  assert.equal(set("primaries", "blue_hue"), 0.17);
  assert.deepEqual([set("omarawgrade", "lift_H"), set("omarawgrade", "lift_C")], [320, 0.012]);
  assert.equal(ops.filter((o) => o.op === "engine.setCurve").length, 1);
  assert.throws(() => plan(normalize({ mixer: { red: [1, 0, 0] } }), { ...s, mixer: undefined }, "/x", 1), /not read yet/);
});

test("styles: every different set of settings worn in a selection, in the order they were made, geometry aside", () => {
  const look = { key: "film:Portra 400", amount: 100 };
  const crop = { l: 0, t: 0.1, r: 1, b: 0.9 };
  const f = (id: number, edit: object | null, since: string, flag = 0) => ({ id, flag, since, edit: edit && { ...NO_EDIT, ...edit } });
  const list = [
    f(1, { look, exposure: 0.4 }, "2026-12-22T11:00:00Z"),
    f(2, { look, exposure: 0.2 }, "2026-12-22T12:00:00Z"),
    f(3, { look, exposure: 0.2, crop, angle: 1 }, "2026-12-22T10:00:00Z"),
    f(4, { crop }, "2026-12-22T09:00:00Z"),
    f(5, { exposure: 1 }, "2026-12-22T08:00:00Z", -1),
    f(6, null, ""),
  ];
  const got = styles(list);
  assert.deepEqual(got.map((s) => s.ids), [[2, 3], [1]], "a crop alone and a rejected frame give no style");
  assert.equal(got[0].edit.crop, null);
  const worn = withSettings({ ...NO_EDIT, crop, turn: 1 }, got[1].edit);
  assert.deepEqual([worn.crop, worn.turn, worn.exposure], [crop, 1, 0.4], "the frame keeps its geometry");
  assert.equal(JSON.stringify(settingsOf(worn)), got[1].key);
});

test("families: one or two controls of Light apart is a variant, dark to light; anything else is a style of its own", () => {
  const look = { key: "film:Portra 400", amount: 100 };
  const f = (id: number, edit: object) => ({ id, flag: 0, since: `2026-12-22T1${id}:00:00Z`, edit: { ...NO_EDIT, ...edit } });
  const got = families(styles([
    f(1, { look, contrast: 20 }), f(2, { look, contrast: 20, exposure: 0.5 }), f(3, { look, contrast: 10, exposure: -0.5 }),
    f(4, { look, contrast: 20, grain: 10 }), f(5, { look, contrast: 5, exposure: 1, shadows: 20, scale: 3 }),
  ]));
  assert.deepEqual(got.map((x) => x.variants.map((s) => s.ids[0])), [[3, 1, 2], [4], [5]]);
  const tried = [{ ...NO_EDIT, look, contrast: 20, exposure: 1 }, { ...NO_EDIT, exposure: 2 }];
  assert.deepEqual(families(styles([f(1, { look, contrast: 20 })]), tried).map((x) => x.variants.map((v) => v.edit.exposure)), [[0, 1]], "what was tried stays beside its style and makes none of its own");
});

test("store: a finished selection says so until new frames come; its posts are counted by where they stand", () => {
  const s = new Store(":memory:");
  const sel = { slug: "coffee", title: "Coffee", note: "", frames: [frame(1), frame(2)] };
  s.putSelection(sel, "2026-12-23T00:00:00Z");
  assert.equal(s.finish("coffee", true, "2026-12-23T01:00:00Z").done, "2026-12-23T01:00:00Z");
  s.putSelection(sel, "2026-12-23T02:00:00Z");
  assert.ok(s.selections()[0].done, "the same frames pushed again leave it finished");
  s.putSelection({ ...sel, frames: [...sel.frames, frame(3)] }, "2026-12-23T03:00:00Z");
  assert.equal(s.selections()[0].done, null);
  assert.equal(s.selections()[0].posts, null);
  assert.throws(() => s.finish("nothing", true, "2026-12-23T01:00:00Z"), /no selection/);
});

test("store: a selection in the camera's format says so, and a push without it goes back to 4:5", () => {
  const s = new Store(":memory:");
  const sel = { slug: "family", title: "Family", note: "", frames: [frame(1)] };
  s.putSelection({ ...sel, format: "original" }, "2026-12-24T00:00:00Z");
  assert.equal(s.selection("family")!.summary.format, "original");
  s.putSelection(sel, "2026-12-24T01:00:00Z");
  assert.equal(s.selections()[0].format, null);
  assert.equal(checkRequest({ slug: "a", title: "A", format: "original", frames: [{ id: 1 }] }).format, "original");
  assert.throws(() => checkRequest({ slug: "a", title: "A", format: "square", frames: [{ id: 1 }] }), /format/);
});

test("edit: scale 3 is OmaRAW's own Saturation and full zones; older edits keep theirs", () => {
  const b = { temp: 5000, tint: 0, contrast: 1.5, chroma: 0.1, vibrance: 0 };
  const now = toOmaraw(checkEdit({ ...NO_EDIT, saturation: -100, shadows: 100, scale: 3 }), b);
  assert.deepEqual([now.saturation, now.chroma], [-1, 0.1]);
  assert.equal(now.zones[3], 2);
  const old = toOmaraw(checkEdit({ ...NO_EDIT, saturation: -100 }), b);
  assert.deepEqual([old.saturation, old.chroma], [0, -0.4]);
  assert.equal(normalize({ exposure: 1, scale: 3 }).scale, undefined, "left out while it changes nothing");
  // two sliders of neighbouring tones at full never turn the tones over by more than their EV
  for (const k of ["whites", "highlights", "shadows", "blacks"] as const) for (const v of [-100, 100]) {
    const z = toOmaraw(normalize({ [k]: v, scale: 3 }), b).zones;
    for (let i = 1; i < 9; i++) assert.ok(Math.abs(z[i] - z[i - 1]) <= 1, `${k} ${v} zone ${i}`);
  }
});

test("edit: halation is left out at zero, so older edits stay the same text, and goes into OmaRAW's module", () => {
  assert.equal(JSON.stringify(checkEdit({ ...NO_EDIT, halation: 0 })), JSON.stringify(checkEdit(NO_EDIT)));
  const e = checkEdit({ ...NO_EDIT, halation: 60 });
  assert.equal(describeEdit(NO_EDIT, e), "Halation +60");
  const ops = plan(e, { exposure: 0, contrast: 1.5, chroma: 0, end: 5, orientation: 0, ownGeometry: false, at: "" }, "/tmp/x.jpg", 1600);
  const args = ops.map((o) => o.args as unknown[] | undefined);
  assert.deepEqual(args.filter((a) => a?.[0] === "omarawhalation").map((a) => a![1]), ["scatter", "dye", "boost", "threshold", "strength"]);
});

test("film tables: the films of site/films.json have a key of their own, apart from the camera's", () => {
  const dir = mkdtempSync(join(tmpdir(), "looks-"));
  for (const n of ["astia_sRGB--ab12.cube", "film Portra 400_sRGB--cd34.cube", "notes.txt"]) writeFileSync(join(dir, n), "");
  assert.deepEqual(Object.keys(lookPaths(dir)).sort(), ["film:Portra 400", "fuji:astia"]);
  assert.equal(checkEdit({ ...EDIT, look: { key: "film:Portra 400", amount: 100 } }).look!.key, "film:Portra 400");
  const { films } = JSON.parse(readFileSync(join(import.meta.dirname, "../site/films.json"), "utf8"));
  const names = films.map((x: string[]) => x[1]);
  assert.equal(new Set(names).size, names.length, "no name twice");
});

test("presets: every filter they name is a film of the list, and none sets the exposure", async () => {
  const { films } = JSON.parse(readFileSync(join(import.meta.dirname, "../site/films.json"), "utf8"));
  const names = new Set(films.map((x: string[]) => x[1]));
  const src = readFileSync(join(import.meta.dirname, "../site/src/lib/library.ts"), "utf8");
  const used = [...src.matchAll(/film\("([^"]+)"/g)].map((m) => m[1]);
  assert.ok(used.length > 40);
  assert.deepEqual(used.filter((n) => !names.has(n)), []);
  assert.doesNotMatch(src, /exposure:/);
});
