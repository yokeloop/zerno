import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { albumOf, nameOf, pickedFor, placeOf } from "../src/moments/build.ts";
import { createMoments, makeAuth } from "../src/moments/server.ts";

const PASSWORD = "mango-harbour-41";

async function up(now?: () => number) {
  const data = mkdtempSync(join(tmpdir(), "moments-"));
  for (const slug of ["family", "other"]) {
    mkdirSync(join(data, slug, "full"), { recursive: true });
    writeFileSync(join(data, slug, "album.json"), JSON.stringify({ title: slug, days: [], zips: {} }));
    writeFileSync(join(data, slug, "auth.json"), JSON.stringify(await makeAuth(slug === "family" ? PASSWORD : "another-password")));
    writeFileSync(join(data, slug, "full", "a-1.jpg"), "0123456789");
    writeFileSync(join(data, slug, "full.zip"), "zipzipzip");
  }
  const server = createMoments({ data, secret: "s".repeat(40), now });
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
  assert.deepEqual(albumOf("Family", picked, {}).days.map((d) => [d.date, d.place, d.photos.length]), [["2026-10-22", "Бангкок", 1], ["2026-10-22", "Бали", 1], ["2026-10-23", "Бали", 2]]);
  assert.equal(nameOf(all[0]), "2026-10-23-1400-3.jpg");
  assert.throws(() => pickedFor([f(1, "2026-10-22T09:30:00", "", { edit_state: "pending" })]), /site apply/);
});
