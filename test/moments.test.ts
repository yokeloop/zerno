import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { albumOf, lockAlbum, nameOf, pickedFor, placeOf } from "../src/moments/build.ts";
import { createMoments, makeAuth } from "../src/moments/server.ts";

const PASSWORD = "mango-harbour-41";

async function up(now?: () => number) {
  const data = mkdtempSync(join(tmpdir(), "moments-"));
  for (const slug of ["family", "other"]) {
    mkdirSync(join(data, slug, "full"), { recursive: true });
    writeFileSync(join(data, slug, "album.json"), JSON.stringify({ title: slug, chapters: [], zips: {} }));
    writeFileSync(join(data, slug, "auth.json"), JSON.stringify(await makeAuth(slug === "family" ? PASSWORD : "another-password")));
    writeFileSync(join(data, slug, "full", "a-1.jpg"), "0123456789");
    writeFileSync(join(data, slug, "full.zip"), "zipzipzip");
  }
  const page = mkdtempSync(join(tmpdir(), "moments-page-"));
  for (const f of ["home", "login", "album"]) copyFileSync(join(import.meta.dirname, "../moments", `${f}.html`), join(page, `${f}.html`));
  mkdirSync(join(page, "assets"));
  writeFileSync(join(page, "assets", "album-Ab_1.js"), "1");
  writeFileSync(join(page, "secret.js"), "1");
  const server = createMoments({ data, page, secret: "s".repeat(40), now });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const login = (slug: string, password: string, ip = "1.1.1.1") => fetch(`${base}/${slug}`, { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", "x-real-ip": ip }, body: new URLSearchParams({ password }) });
  const cookie = (r: Response) => r.headers.get("set-cookie")!.split(";")[0];
  return { data, server, base, login, cookie };
}

test("moments: nothing of an album is served without its password, and one album's cookie opens no other", async () => {
  const { server, base, login, cookie } = await up();
  try {
    for (const p of ["album.json", "full/a-1.jpg", "full.zip", "auth.json"]) assert.equal((await fetch(`${base}/family/${p}`)).status, 401, p);
    assert.match(await (await fetch(`${base}/family`)).text(), /Пароль/);
    const nobody = await (await fetch(`${base}/no-such-album`)).text();
    assert.equal(nobody, await (await fetch(`${base}/family`)).text(), "an album that is not there looks the same");
    const r = await login("family", ` ${PASSWORD} `);
    assert.equal(r.status, 303);
    assert.match(r.headers.get("set-cookie")!, /Path=\/family;.*HttpOnly; Secure; SameSite=Lax/);
    const headers = { cookie: cookie(r) };
    assert.equal((await fetch(`${base}/family/album.json`, { headers })).status, 200);
    assert.equal((await fetch(`${base}/other/album.json`, { headers })).status, 401);
    for (const p of ["auth.json", "full/..%2fauth.json", "../other/album.json", "full/%2e%2e/auth.json"]) assert.notEqual((await fetch(`${base}/family/${p}`, { headers })).status, 200, p);
    const forged = headers.cookie.replace(/=(\d+)/, (_, n) => `=${Number(n) + 1}`);
    assert.equal((await fetch(`${base}/family/album.json`, { headers: { cookie: forged } })).status, 401);
  } finally {
    server.close();
  }
});

test("moments: wrong passwords from one address are stopped, other addresses are not", async () => {
  let t = Date.now();
  const { server, login } = await up(() => t);
  try {
    for (let i = 0; i < 10; i++) assert.equal((await login("family", "wrong")).status, 401);
    assert.equal((await login("family", PASSWORD)).status, 429);
    assert.equal((await login("family", PASSWORD, "2.2.2.2")).status, 303);
    assert.equal((await login("no-such-album", PASSWORD, "2.2.2.2")).status, 401);
    t += 16 * 60_000;
    assert.equal((await login("family", PASSWORD)).status, 303);
  } finally {
    server.close();
  }
});

test("moments: a new password ends the old visits; a download goes on from where it broke", async () => {
  const { data, server, base, login, cookie } = await up();
  try {
    const headers = { cookie: cookie(await login("family", PASSWORD)) };
    const part = await fetch(`${base}/family/full.zip`, { headers: { ...headers, range: "bytes=3-" } });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get("content-range"), "bytes 3-8/9");
    assert.equal(await part.text(), "zipzip");
    assert.match(part.headers.get("content-disposition")!, /family-full\.zip/);
    writeFileSync(join(data, "family", "auth.json"), JSON.stringify(await makeAuth("a-new-password")));
    assert.equal((await fetch(`${base}/family/full.zip`, { headers })).status, 401);
  } finally {
    server.close();
  }
});

test("moments: the album takes the picked frames in the order of the days, by the place a person would name", () => {
  const f = (id: number, captured: string, place: string, over = {}) => ({ id, captured, place, w: 3, h: 2, flag: 1, edit_state: null, ...over }) as any;
  assert.equal(placeOf("место-не-точно, Пхукет"), "Пхукет");
  assert.equal(placeOf("Чиангмай, Mae Rim, горы"), "Чиангмай");
  assert.equal(placeOf("место-не-точно"), "");
  const all = [f(3, "2026-10-23T14:00:00", "Бали"), f(1, "2026-10-22T09:30:00", "Бангкок"), f(2, "2026-10-22T18:00:00", "Бали"), f(4, "2026-10-23T15:00:00", ""), f(5, "2026-10-23T16:00:00", "Бали", { flag: -1 })];
  const picked = pickedFor(all);
  assert.deepEqual(picked.map((x) => x.id), [1, 2, 3, 4]);
  const shape = (a: ReturnType<typeof albumOf>) => a.chapters.map((c) => [c.name, c.days.map((d) => [d.date, d.scenes.map((s) => [s.title, s.photos.length])])]);
  assert.deepEqual(shape(albumOf("Family", picked, {})), [["Бангкок", [["2026-10-22", [["", 1]]]]], ["Бали", [["2026-10-22", [["", 1]]], ["2026-10-23", [["", 1], ["", 1]]]]]], "a frame without a place stays in its chapter, a pause makes a scene");
  const told = albumOf("Family", picked, {}, { lead: "Осень.", cover: 3, chapters: [{ from: 1, name: "Дорога" }, { from: 3, name: "Остров", photo: 4 }], scenes: [{ from: 1, title: "Утро" }, { from: 3, title: "Пляж" }] });
  assert.deepEqual(shape(told), [["Дорога", [["2026-10-22", [["Утро", 2]]]]], ["Остров", [["2026-10-23", [["Пляж", 2]]]]]]);
  assert.deepEqual([told.cover!.file, told.chapters[1].photo!.file], ["2026-10-23-1400-3.jpg", "2026-10-23-1500-4.jpg"]);
  assert.throws(() => albumOf("Family", picked, {}, { cover: 5 }), /#5, the cover, is not in the album/);
  assert.equal(nameOf(all[0]), "2026-10-23-1400-3.jpg");
  assert.throws(() => pickedFor([f(1, "2026-10-22T09:30:00", "", { edit_state: "pending" })]), /site apply/);
});

test("moments: the built page's own files are served to anyone, nothing else of its folder is", async () => {
  const { server, base } = await up();
  try {
    const js = await fetch(`${base}/-/assets/album-Ab_1.js`);
    assert.deepEqual([js.status, js.headers.get("content-type")], [200, "text/javascript; charset=utf-8"]);
    for (const p of ["secret.js", "assets/no.js", "assets/../secret.js", "assets/%2e%2e/secret.js", "assets/..%2fsecret.js"]) assert.notEqual((await fetch(`${base}/-/${p}`)).status, 200, p);
  } finally {
    server.close();
  }
});

test("moments: the grid cuts no photo and moves none, large rows and small ones take turns", async () => {
  (globalThis as any).location = { pathname: "/family" };
  const { rows, span } = await import("../moments/src/lib.ts" as string);
  const up = { w: 2, h: 3 }, wide = { w: 3, h: 2 };
  const photos = [wide, up, up, up, up, up, wide, wide, up, up].map((p, n) => ({ ...p, n }));
  const r: (typeof photos)[] = rows(photos, [2.4, 3.3]);
  assert.deepEqual(r.flat().map((p) => p.n), photos.map((p) => p.n));
  for (const row of r) { const s = row.reduce((a, p) => a + p.w / p.h, 0); assert.ok(s > 1.3 && s < 4.6, String(s)); }
  assert.deepEqual([span("2026-10-22", "2026-11-01"), span("2026-11-02", "2026-11-07")], ["22 октября — 1 ноября", "2–7 ноября"]);
});

test("lockAlbum: a second upload is refused, a lock of a dead process is taken over", () => {
  const was = process.env.ZERNO_MOMENTS_CACHE;
  const root = (process.env.ZERNO_MOMENTS_CACHE = mkdtempSync(join(tmpdir(), "moments-lock-")));
  try {
    const release = lockAlbum("family");
    assert.throws(() => lockAlbum("family"), /already on its way/);
    lockAlbum("other")();
    release();
    assert.equal(existsSync(join(root, "family/push.lock")), false);
    writeFileSync(join(root, "family/push.lock"), "999999999");
    lockAlbum("family")();
  } finally {
    if (was === undefined) delete process.env.ZERNO_MOMENTS_CACHE;
    else process.env.ZERNO_MOMENTS_CACHE = was;
  }
});

test("moments: a card lets out one picture, the title and the lead, and only of an album that has it", async () => {
  const { data, server, base } = await up();
  try {
    assert.equal((await fetch(`${base}/family/card.jpg`)).status, 401);
    assert.doesNotMatch(await (await fetch(`${base}/family`)).text(), /og:/);
    const album = { title: 'Бали "и" <b>', lead: "Осень $& 2026.", card: "abc", chapters: [], zips: {} };
    writeFileSync(join(data, "family", "album.json"), JSON.stringify(album));
    writeFileSync(join(data, "family", "card.jpg"), "jpeg");
    const door = await (await fetch(`${base}/family`)).text();
    assert.match(door, /og:title" content="Бали &#34;и&#34; &#60;b&#62;"/);
    assert.match(door, /og:description" content="Осень \$&#38; 2026\. Фотограф: instagram\.com\/helios_m42"/);
    assert.match(door, /og:image" content="https:\/\/moments\.x9b\.dev\/family\/card\.jpg\?abc"/);
    assert.equal((await fetch(`${base}/family/card.jpg`)).status, 200);
    for (const p of ["album.json", "full/a-1.jpg", "full.zip"]) assert.equal((await fetch(`${base}/family/${p}`)).status, 401, p);
    assert.match(await (await fetch(`${base}/robots.txt`)).text(), /TelegramBot\n[^]*Allow: \/\n\nUser-agent: \*\nDisallow: \//);
  } finally {
    server.close();
  }
});
