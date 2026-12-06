// The token step of tick: --dry-run never refreshes, a live run refreshes once,
// a failed refresh returns false, a fresh token is left alone.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Api, Ig } from "../src/instagram.ts";
import { refreshBeforeTick } from "../src/token.ts";

const TOKEN = "made-up-token-0000";

function ig(tokenExpiresAt: string | null): Ig {
  const api: Api = async () => {
    throw new Error("no Graph API call expected");
  };
  return { cfg: { userId: "42", token: TOKEN, api: "https://graph.example/v25.0", tokenExpiresAt, file: "/dev/null" }, api, sleep: async () => {}, log: () => {} };
}

function stub(result: () => string) {
  const s = { calls: 0, refresh: async (_: Ig) => {
    s.calls++;
    return result();
  } };
  return s;
}

test("refreshBeforeTick: --dry-run does not refresh", async () => {
  const s = stub(() => "2027-01-27T00:00:00Z");
  const lines: string[] = [];
  assert.equal(await refreshBeforeTick(ig(null), true, (m) => lines.push(m), s.refresh), true);
  assert.equal(s.calls, 0);
  assert.match(lines.join("\n"), /--dry-run does not refresh/);
});

test("refreshBeforeTick: a live run refreshes once", async () => {
  const s = stub(() => "2027-01-27T00:00:00Z");
  const lines: string[] = [];
  assert.equal(await refreshBeforeTick(ig(null), false, (m) => lines.push(m), s.refresh), true);
  assert.equal(s.calls, 1);
  assert.match(lines.join("\n"), /token refreshed until 2027-01-27T00:00:00Z/);
});

test("refreshBeforeTick: a failed refresh returns false", async () => {
  const s = stub(() => {
    throw new Error("refresh_access_token: HTTP 400");
  });
  const lines: string[] = [];
  assert.equal(await refreshBeforeTick(ig(null), false, (m) => lines.push(m), s.refresh), false);
  assert.match(lines.join("\n"), /token not refreshed/);
});

test("refreshBeforeTick: a fresh token is left alone", async () => {
  const s = stub(() => "2027-01-27T00:00:00Z");
  const lines: string[] = [];
  const fresh = new Date(Date.now() + 60 * 86_400_000).toISOString();
  assert.equal(await refreshBeforeTick(ig(fresh), false, (m) => lines.push(m), s.refresh), true);
  assert.equal(s.calls, 0);
  assert.deepEqual(lines, []);
});
