// What a logged-in page is, for the tests of the review site.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Auth } from "../src/site/auth.ts";

export const OWNER = 4242, BOT = 777;
let cookie = "";
/** Names the owner of a site about to start in `data` and remembers a visit of theirs. */
export function owner(data: string, token: string, now = Date.now()): string {
  mkdirSync(data, { recursive: true });
  writeFileSync(join(data, "auth.json"), JSON.stringify({ owner: OWNER, bot: BOT, epoch: 1 }));
  return (cookie = new Auth(join(data, "auth.json"), token, () => now).cookie().split(";")[0]);
}
/** fetch as the photographer's page does it. */
export const asOwner: typeof fetch = (url, init) => fetch(url, { ...init, headers: { cookie, ...(init?.headers as Record<string, string>) } });
