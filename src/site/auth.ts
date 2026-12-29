// Who may see grain: one Telegram account, the photographer's (2026-12-24, when the site was
// opened to the internet). Two ways in, both ending in the same signed cookie:
//   - inside Telegram the app hands over its launch data, signed by Telegram itself (Ed25519, the
//     public key below: the bot's token never comes to this machine);
//   - in the installed app or a browser the page shows a number and a link to the bot, and the
//     photographer picks the same number there. The bot answers through /api/bot, tailnet only.
// <data>/auth.json: {"owner": <Telegram id>, "bot": <bot id>, "epoch": <n>}; a new epoch ends every visit.

import { createHmac, createPublicKey, randomBytes, randomInt, timingSafeEqual, verify, type KeyObject } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";

export interface AuthFile { owner: number; bot: number; epoch: number }

const TELEGRAM = "e7bf03a2fa4602af4580703d88dda5bb59f32ed8b02a56c187fe7d34caed242d";
export const ed25519 = (hex: string): KeyObject => createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(hex, "hex")]), format: "der", type: "spki" });

export const COOKIE = "__Host-grain";
const DAYS = 90;
const FRESH = 3600_000;
const WAIT = 5 * 60_000;

const same = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** The key of the bot's calls, made of the agent's token: dirac holds this one and cannot be the agent. */
export const botKey = (token: string): string => createHmac("sha256", token).update("grain bot").digest("hex");
/** The key of the Threads publisher on dirac: it reads and settles that queue and nothing else. */
export const threadsKey = (token: string): string => createHmac("sha256", token).update("threads publisher").digest("hex");

/** "Chrome on Android", for the question in the bot. */
export function deviceOf(ua: string): string {
  const os = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iPhone" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "an unknown device";
  const app = /Firefox/.test(ua) ? "Firefox" : /Edg/.test(ua) ? "Edge" : /Chrome|CriOS/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "A browser";
  return `${app} on ${os}`;
}

interface Attempt { id: string; code: string; number: number; numbers: number[]; device: string; ip: string; until: number; state: "waiting" | "yes" }

export class Auth {
  private file: AuthFile;
  private key: Buffer;
  private attempts = new Map<string, Attempt>();
  private path: string;
  private now: () => number;
  private telegram: KeyObject;
  constructor(path: string, token: string, now: () => number, telegram: KeyObject = ed25519(TELEGRAM)) {
    this.path = path;
    this.now = now;
    this.telegram = telegram;
    const f = JSON.parse(readFileSync(path, "utf8"));
    if (!Number.isInteger(f.owner) || f.owner <= 0 || !Number.isInteger(f.bot) || f.bot <= 0) throw new Error(`${path}: owner and bot are Telegram ids`);
    this.file = { owner: f.owner, bot: f.bot, epoch: Number.isInteger(f.epoch) ? f.epoch : 1 };
    this.key = createHmac("sha256", token).update("grain session").digest();
  }

  private sign(until: number): string {
    return createHmac("sha256", this.key).update(`${this.file.owner}|${this.file.epoch}|${until}`).digest("base64url");
  }
  cookie(): string {
    const until = this.now() + DAYS * 86_400_000;
    return `${COOKIE}=${until}.${this.sign(until)}; Path=/; Max-Age=${DAYS * 86_400}; HttpOnly; Secure; SameSite=Lax`;
  }
  static gone = `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
  known(cookies: string | undefined): boolean {
    const v = (cookies ?? "").split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1).split(".");
    if (!v || v.length !== 2 || !/^\d{13}$/.test(v[0]) || Number(v[0]) < this.now()) return false;
    return same(v[1], this.sign(Number(v[0])));
  }
  /** Every visit everywhere ends. */
  endAll(): void {
    this.file.epoch++;
    writeFileSync(`${this.path}.tmp`, JSON.stringify(this.file), { mode: 0o600 });
    renameSync(`${this.path}.tmp`, this.path);
    this.attempts.clear();
  }

  /** The launch data of the app inside Telegram: signed by Telegram, for our bot, fresh, the owner's. */
  launched(data: string): boolean {
    const p = new URLSearchParams(data);
    const names = [...p.keys()];
    if (data.length > 8000 || new Set(names).size !== names.length) return false;
    const signature = p.get("signature") ?? "", at = Number(p.get("auth_date")) * 1000;
    if (!signature || !(at <= this.now() + 60_000 && at > this.now() - FRESH)) return false;
    const text = `${this.file.bot}:WebAppData\n${names.filter((k) => k !== "hash" && k !== "signature").sort().map((k) => `${k}=${p.get(k)}`).join("\n")}`;
    const sig = Buffer.from(signature, "base64url");
    if (sig.length !== 64 || !verify(null, Buffer.from(text), this.telegram, sig)) return false;
    try {
      return JSON.parse(p.get("user") ?? "").id === this.file.owner;
    } catch {
      return false;
    }
  }

  private sweep(): void {
    for (const [k, a] of this.attempts) if (a.until < this.now()) this.attempts.delete(k);
  }
  /** `id` stays with the page and takes the cookie, `code` goes to the bot; neither opens anything alone. */
  start(ua: string, ip: string): { id: string; code: string; number: number } | null {
    this.sweep();
    const all = [...this.attempts.values()];
    if (all.length >= 200) return null;
    // one address keeps its last few
    const mine = all.filter((a) => a.ip === ip);
    if (mine.length >= 4) this.attempts.delete(mine[0].id);
    const numbers: number[] = [];
    while (numbers.length < 3) {
      const n = randomInt(10, 100);
      if (!numbers.includes(n)) numbers.push(n);
    }
    const a: Attempt = { id: randomBytes(32).toString("base64url"), code: randomBytes(16).toString("hex"), number: numbers[randomInt(3)], numbers, device: deviceOf(ua), ip, until: this.now() + WAIT, state: "waiting" };
    this.attempts.set(a.id, a);
    return { id: a.id, code: a.code, number: a.number };
  }
  poll(id: unknown): "waiting" | "yes" | "gone" {
    this.sweep();
    const a = typeof id === "string" ? this.attempts.get(id) : undefined;
    if (!a) return "gone";
    if (a.state === "yes") this.attempts.delete(a.id);
    return a.state;
  }
  private byCode(code: string): Attempt | undefined {
    this.sweep();
    return [...this.attempts.values()].find((a) => a.state === "waiting" && same(a.code, code));
  }
  question(code: string): { device: string; ip: string; numbers: number[] } | null {
    const a = this.byCode(code);
    return a ? { device: a.device, ip: a.ip, numbers: a.numbers } : null;
  }
  /** The logins that wait for an answer, the newest first: the bot asks about them when the owner writes to it. */
  waiting(): { code: string; device: string; ip: string; numbers: number[] }[] {
    this.sweep();
    return [...this.attempts.values()].filter((a) => a.state === "waiting").reverse().slice(0, 3).map((a) => ({ code: a.code, device: a.device, ip: a.ip, numbers: a.numbers }));
  }
  /** One answer to an attempt: the right number lets the page in, anything else ends it. */
  answer(code: string, number: unknown): boolean {
    const a = this.byCode(code);
    if (!a) return false;
    if (number !== a.number) return this.attempts.delete(a.id), false;
    a.state = "yes";
    return true;
  }
}
