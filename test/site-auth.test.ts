import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Auth, botKey, COOKIE, deviceOf } from "../src/site/auth.ts";
import { pageUrl, siteConfig } from "../src/site/client.ts";
import { createSite } from "../src/site/server.ts";
import { BOT, OWNER, owner } from "./login.ts";

const KEYS = generateKeyPairSync("ed25519");
const TOKEN = "agent-token", BOTH = { authorization: `Bearer ${botKey(TOKEN)}` };

async function up(over: { agentHost?: string } = {}) {
  const data = mkdtempSync(join(tmpdir(), "grain-auth-")), dist = mkdtempSync(join(tmpdir(), "grain-dist-"));
  let t = Date.now();
  const cookie = owner(data, TOKEN, t);
  mkdirSync(join(data, "img"));
  mkdirSync(join(dist, "assets"));
  mkdirSync(join(dist, "looks"));
  writeFileSync(join(data, "img", "5-s.jpg"), "jpeg");
  for (const [f, x] of [["index.html", "<title>grain</title>"], ["sw.js", "1"], ["assets/a-1.js", "1"], ["looks/index.json", "[]"], ["looks/x.png", "p"], ["jobs.json", "[]"]]) writeFileSync(join(dist, f), x);
  const { server } = createSite({ data, token: TOKEN, trackToken: "pw", static: dist, telegram: KEYS.publicKey, now: () => new Date(t), ...over });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port, url = `http://127.0.0.1:${port}`;
  return { data, url, port, cookie, later: (ms: number) => (t += ms), at: () => t, close: () => new Promise<void>((r) => server.close(() => r())) };
}
const post = (url: string, body: unknown, headers: Record<string, string> = {}) => fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

function launch(at: number, over: Record<string, string> = {}, key = KEYS.privateKey, bot = BOT): string {
  const f: Record<string, string> = { auth_date: String(Math.floor(at / 1000)), query_id: "AAF", user: JSON.stringify({ id: OWNER, first_name: "Ф" }), ...over };
  const text = `${bot}:WebAppData\n${Object.keys(f).sort().map((k) => `${k}=${f[k]}`).join("\n")}`;
  return new URLSearchParams({ ...f, hash: "00", signature: sign(null, Buffer.from(text), key).toString("base64url") }).toString();
}

test("auth: without a login no address gives anything but the page's own code", async () => {
  const s = await up();
  try {
    // every route of the server that is not the page, read from its source, so a new one cannot be forgotten here
    const source = readFileSync(new URL("../src/site/server.ts", import.meta.url), "utf8");
    const plain = [...source.matchAll(/path === "(\/api\/[^"]+)"/g)].map((m) => m[1]);
    assert.ok(plain.length > 8);
    const open = new Set(["/api/login/telegram", "/api/login/start", "/api/login/poll", "/api/logout"]);
    const all = [...new Set([...plain.filter((p) => !open.has(p)), "/api/selections/family", "/api/selections/family/done", "/api/history/5", "/api/edit/5", "/api/series/x/1", "/api/series/x/swap", "/api/agent/selections/x", "/api/anything", "/img/5-s.jpg", "/looks/index.json", "/looks/x.png", "/jobs.json", "/no/such"])];
    for (const p of all) for (const method of ["GET", "POST", "PUT", "DELETE", "HEAD"]) {
      const r = await fetch(s.url + p, { method, ...(method === "POST" || method === "PUT" ? { body: "{}" } : {}) });
      assert.equal(r.status, 401, `${method} ${p}`);
    }
    for (const p of ["/", "/s/family?f=5", "/queue", "/sw.js", "/assets/a-1.js"]) assert.equal((await fetch(s.url + p)).status, 200, p);
    for (const p of ["/img/5-s.jpg", "/api/me", "/api/selections", "/looks/index.json"]) assert.equal((await fetch(s.url + p, { headers: { cookie: s.cookie } })).status, 200, p);
    const r = await fetch(s.url + "/");
    assert.match(r.headers.get("content-security-policy")!, /frame-ancestors 'none'/);
  } finally {
    await s.close();
  }
});

test("auth: a cookie that is forged, old, or older than «log out everywhere» opens nothing", async () => {
  const s = await up();
  const me = async (cookie: string) => (await fetch(`${s.url}/api/me`, { headers: { cookie } })).status;
  try {
    assert.equal(await me(s.cookie), 200);
    const [until, sig] = s.cookie.slice(COOKIE.length + 1).split(".");
    for (const c of [`${COOKIE}=${Number(until) + 1}.${sig}`, `${COOKIE}=${until}.`, `${COOKIE}=${until}`, `${COOKIE}=`, `x${s.cookie}`]) assert.equal(await me(c), 401, c);
    const other = new Auth(join(s.data, "auth.json"), "another-token", s.at).cookie().split(";")[0];
    assert.equal(await me(other), 401);
    assert.equal((await post(`${s.url}/api/bot/logout`, {}, { authorization: `Bearer ${TOKEN}` })).status, 401, "the agent is not the bot");
    assert.equal((await post(`${s.url}/api/bot/logout`, {}, BOTH)).status, 200);
    assert.equal(await me(s.cookie), 401);
    const fresh = new Auth(join(s.data, "auth.json"), TOKEN, s.at).cookie().split(";")[0];
    assert.equal(await me(fresh), 200, "the new epoch is kept on the disk");
    s.later(91 * 86_400_000);
    assert.equal(await me(fresh), 401);
  } finally {
    await s.close();
  }
});

test("auth: inside Telegram only the owner's own fresh launch, signed by Telegram for this bot, logs in", async () => {
  const s = await up();
  const go = async (data: string) => (await post(`${s.url}/api/login/telegram`, { data })).status;
  try {
    const r = await post(`${s.url}/api/login/telegram`, { data: launch(s.at()) });
    assert.equal(r.status, 200);
    const set = r.headers.get("set-cookie")!;
    for (const w of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/"]) assert.ok(set.includes(w), w);
    assert.equal((await fetch(`${s.url}/api/me`, { headers: { cookie: set.split(";")[0] } })).status, 200);
    assert.equal(await go(launch(s.at(), { user: JSON.stringify({ id: 1 }) })), 401, "someone else");
    assert.equal(await go(launch(s.at() - 2 * 3600_000)), 401, "an old launch");
    assert.equal(await go(launch(s.at() + 3600_000)), 401, "from the future");
    assert.equal(await go(launch(s.at(), {}, generateKeyPairSync("ed25519").privateKey)), 401, "not signed by Telegram");
    assert.equal(await go(launch(s.at(), {}, KEYS.privateKey, 1)), 401, "another bot's app");
    assert.equal(await go(launch(s.at(), { user: JSON.stringify({ id: 1 }) }).replace("%3A1%7D", `%3A${OWNER}%7D`)), 401, "changed after the signature");
    assert.equal(await go(`${launch(s.at(), { user: JSON.stringify({ id: 1 }) })}&user=${encodeURIComponent(JSON.stringify({ id: OWNER }))}`), 401, "a second user in the data");
    for (const x of ["", "signature=", "user=%7B%7D&auth_date=1&signature=AA"]) assert.equal(await go(x), 401);
  } finally {
    await s.close();
  }
});

test("auth: the page's number picked in the bot lets that page in, once", async () => {
  const s = await up();
  const start = async () => (await post(`${s.url}/api/login/start`, {})).json();
  const poll = async (id: string) => post(`${s.url}/api/login/poll`, { id });
  const ask = (code: string, headers = BOTH) => fetch(`${s.url}/api/bot/login/${code}`, { headers });
  const pick = async (code: string, number: unknown) => (await (await post(`${s.url}/api/bot/login/${code}`, { number }, BOTH)).json()).ok;
  try {
    const a = await start();
    assert.notEqual(a.id, a.code);
    assert.equal((await ask(a.code, {} as any)).status, 401);
    const q = await (await ask(a.code)).json();
    assert.ok(q.numbers.length === 3 && q.numbers.includes(a.number));
    let r = await poll(a.id);
    assert.deepEqual([await r.json(), r.headers.get("set-cookie")], [{ state: "waiting" }, null]);
    assert.equal((await (await poll(a.code)).json()).state, "gone", "the link of the bot does not take the cookie");
    assert.equal(await pick(a.code, a.number), true);
    r = await poll(a.id);
    assert.equal((await fetch(`${s.url}/api/me`, { headers: { cookie: r.headers.get("set-cookie")!.split(";")[0] } })).status, 200);
    assert.equal((await (await poll(a.id)).json()).state, "gone", "once");
    // a wrong number, «not me» and five minutes each end the attempt
    const b = await start(), wrong = (await (await ask(b.code)).json()).numbers.find((n: number) => n !== b.number);
    assert.equal(await pick(b.code, wrong), false);
    assert.equal(await pick(b.code, b.number), false);
    const c = await start();
    assert.equal(await pick(c.code, null), false);
    assert.equal((await (await poll(c.id)).json()).state, "gone");
    const d = await start();
    s.later(5 * 60_000 + 1);
    assert.equal((await ask(d.code)).status, 404);
    assert.equal(await pick(d.code, d.number), false);
    // one address cannot fill the room for others
    const many = [];
    for (let i = 0; i < 9; i++) many.push(await start());
    assert.equal((await (await poll(many[0].id)).json()).state, "gone");
    assert.equal((await (await poll(many[8].id)).json()).state, "waiting");
  } finally {
    await s.close();
  }
});

test("auth: the agent and the bot are answered by their own name only, and another site cannot write", async () => {
  const s = await up({ agentHost: "agent.test" });
  // fetch does not let the Host header be set
  const by = (host: string, path: string, headers: Record<string, string> = {}, method = "GET") =>
    new Promise<number>((ok, no) => request({ host: "127.0.0.1", port: s.port, path, method, headers: { host, ...headers } }, (r) => (r.resume(), ok(r.statusCode!))).on("error", no).end(method === "GET" ? undefined : "{}"));
  try {
    const agent = { authorization: `Bearer ${TOKEN}` };
    assert.equal(await by("agent.test", "/api/agent/images", agent), 200);
    for (const p of ["/api/agent/images", "/api/bot/login/" + "0".repeat(32), "/api/agent", "/api/bot"]) assert.equal(await by("photo.test", p, { ...agent }), 404, p);
    const cookie = s.cookie;
    assert.equal(await by("photo.test", "/api/logout", { cookie, origin: "https://photo.test" }, "POST"), 200);
    for (const origin of ["https://evil.test", "null"]) assert.equal(await by("photo.test", "/api/decision", { cookie, origin }, "POST"), 403, origin);
    assert.equal(await by("photo.test", "/api/decision", { cookie, origin: "https://photo.test" }, "POST"), 400, "ours, only without an id");
  } finally {
    await s.close();
  }
});

test("auth: the bot is told what asks to come in", () => {
  assert.equal(deviceOf("Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Mobile Safari/537.36"), "Chrome on Android");
  assert.equal(deviceOf("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36"), "Chrome on Linux");
  assert.equal(deviceOf(""), "A browser on an unknown device");
});

test("the commands talk to the agent's address and give the photographer the page's", () => {
  const dir = mkdtempSync(join(tmpdir(), "zerno-cfg-"));
  const file = join(dir, "site.env");
  writeFileSync(file, "ZERNO_SITE_URL=https://agent.example/\nZERNO_SITE_PAGE=https://page.example/\nZERNO_SITE_TOKEN=t\n");
  const cfg = siteConfig({ ZERNO_SITE_CONFIG: file });
  assert.equal(cfg.url, "https://agent.example");
  assert.equal(pageUrl(cfg, "/albums/x"), "https://page.example/albums/x");
  writeFileSync(file, "ZERNO_SITE_URL=https://one.example\nZERNO_SITE_TOKEN=t\n");
  assert.equal(pageUrl(siteConfig({ ZERNO_SITE_CONFIG: file })), "https://one.example");
});

test("the logins that wait, for the bot: the newest first, three at most, none that is answered", () => {
  const dir = mkdtempSync(join(tmpdir(), "zerno-wait-"));
  writeFileSync(join(dir, "auth.json"), JSON.stringify({ owner: 7, bot: 5, epoch: 1 }));
  const a = new Auth(join(dir, "auth.json"), "secret", () => 1_800_000_000_000);
  const all = [1, 2, 3, 4].map((n) => a.start("Chrome Linux", `1.1.1.${n}`)!);
  assert.deepEqual(a.waiting().map((x) => x.code), [all[3].code, all[2].code, all[1].code]);
  a.answer(all[3].code, all[3].number);
  a.answer(all[2].code, 0);
  assert.deepEqual(a.waiting().map((x) => x.code), [all[1].code, all[0].code]);
  assert.ok(!("id" in a.waiting()[0]) && !("number" in a.waiting()[0]), "neither the page's key nor the right number leaves the site");
});
