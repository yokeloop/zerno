// Asia/Bangkok wall time to UTC and back, which post is due, the lock
// marker's age, the failure count, which copy of post.json is newer, and when
// the token is refreshed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyPost, type Post } from "../src/post.ts";
import { dueEntries, failuresSinceScheduled, formatLocal, fresher, isMissed, lockState, parseMarker, zonedToUtc } from "../src/schedule.ts";
import { needsRefresh } from "../src/token.ts";

test("zonedToUtc: Bangkok is UTC+7, across a day boundary; bad input refused", () => {
  assert.equal(zonedToUtc("2026-10-22", "19:00"), "2026-10-22T12:00:00Z");
  assert.equal(zonedToUtc("2026-10-22", "02:30"), "2026-10-21T19:30:00Z");
  assert.equal(zonedToUtc("2026-03-29", "02:30", "Europe/Berlin"), "2026-03-29T01:30:00Z");
  assert.throws(() => zonedToUtc("2026-02-30", "19:00"), /does not exist/);
  assert.throws(() => zonedToUtc("22.10.2026", "19:00"), /YYYY-MM-DD/);
  assert.throws(() => zonedToUtc("2026-10-22", "7pm"), /HH:MM/);
});

test("formatLocal: back to Bangkok wall time", () => {
  assert.equal(formatLocal("2026-10-21T19:30:00Z"), "2026-10-22 02:30");
});

function queued(n: string, at: string | null, status: Post["status"] = "queued"): { dir: string; post: Post } {
  const p = emptyPost(n, "x", null);
  p.status = status;
  p.publish_at = at;
  return { dir: `${n}-x`, post: p };
}

test("dueEntries: queued and come, oldest first; future, approved, published and broken dates left out", () => {
  const now = new Date("2026-10-22T12:00:00Z");
  const pub = queued("006", "2026-10-20T12:00:00Z");
  pub.post.instagram = { media_id: "m", permalink: null, container_id: null, children: [], published_at: null };
  const due = dueEntries(
    [
      queued("003", "2026-10-22T12:00:00Z"),
      queued("004", "2026-10-22T11:30:00Z"),
      queued("005", "2026-10-23T12:00:00Z"),
      queued("007", "2026-10-20T12:00:00Z", "approved"),
      queued("008", "never"),
      pub,
    ],
    now,
  );
  assert.deepEqual(due.map((e) => e.dir), ["004-x", "003-x"]);
});

test("dueEntries: the minute of publish_at decides; a day takes several posts, first the earliest; a failure waits fifteen minutes", () => {
  const at = (iso: string) => new Date(iso);
  const p = () => queued("003", "2026-10-22T11:30:00Z");
  assert.deepEqual(dueEntries([p()], at("2026-10-22T11:29:59Z")), []);
  assert.deepEqual(dueEntries([p()], at("2026-10-22T11:30:00Z")).map((e) => e.dir), ["003-x"]);
  const out = queued("002", "2026-10-22T02:00:00Z", "published");
  out.post.instagram = { media_id: "m", permalink: null, container_id: null, children: [], published_at: "2026-10-22T02:00:30Z" };
  assert.deepEqual(dueEntries([p(), out], at("2026-10-22T11:30:00Z")).map((e) => e.dir), ["003-x"], "a second post on the same day");
  assert.deepEqual(dueEntries([queued("005", "2026-10-22T11:30:00Z"), p(), queued("004", "2026-10-22T11:20:00Z")], at("2026-10-22T11:30:00Z")).map((e) => e.dir), ["004-x", "003-x", "005-x"], "the same time: the lower number first");
  const failed = p();
  failed.post.history.push({ at: "2026-10-22T11:30:20Z", event: "publish_failed" });
  assert.deepEqual(dueEntries([failed], at("2026-10-22T11:40:00Z")), []);
  assert.deepEqual(dueEntries([failed], at("2026-10-22T11:50:20Z")).map((e) => e.dir), ["003-x"]);
});

test("isMissed: over an hour late and still queued; such a post is not due", () => {
  const e = queued("003", "2026-10-20T12:00:00Z");
  assert.equal(isMissed(e.post, new Date("2026-10-20T13:00:00Z")), false);
  assert.equal(isMissed(e.post, new Date("2026-10-20T13:00:01Z")), true);
  assert.deepEqual(dueEntries([e], new Date("2026-10-20T13:00:01Z")), []);
  assert.equal(isMissed(queued("003", "2026-10-20T12:00:00Z", "approved").post, new Date("2026-10-22T12:00:00Z")), false);
});

test("lockState: none is free, under 30 minutes held, older or unreadable stale", () => {
  const now = new Date("2026-10-22T12:00:00Z");
  assert.equal(lockState(null, now), "free");
  assert.equal(lockState(parseMarker('{"at":"2026-10-22T11:45:00Z","host":"dirac","pid":1}'), now), "held");
  assert.equal(lockState(parseMarker('{"at":"2026-10-22T11:29:00Z","host":"dirac","pid":1}'), now), "stale");
  assert.equal(lockState(parseMarker("garbage"), now), "stale");
});

test("failuresSinceScheduled: counts publish_failed after the last scheduled", () => {
  const p = queued("003", "2026-10-22T12:00:00Z").post;
  p.history = [
    { at: "1", event: "publish_failed" },
    { at: "2", event: "scheduled" },
    { at: "3", event: "publish_failed" },
    { at: "4", event: "publish_started" },
    { at: "5", event: "publish_failed" },
  ];
  assert.equal(failuresSinceScheduled(p), 2);
});

test("fresher: the later last history event wins; equal and same text is same", () => {
  const a = queued("003", null).post;
  const b = queued("003", null).post;
  a.history = [{ at: "2026-10-21T01:00:00Z", event: "approved" }];
  b.history = [...a.history, { at: "2026-10-22T12:01:00Z", event: "published" }];
  assert.equal(fresher(b, JSON.stringify(b), a, JSON.stringify(a)), "bucket");
  assert.equal(fresher(a, JSON.stringify(a), b, JSON.stringify(b)), "local");
  assert.equal(fresher(a, JSON.stringify(a), a, JSON.stringify(a)), "same");
  const c = { ...a, status: "approved" as const };
  assert.equal(fresher(c, JSON.stringify(c), a, JSON.stringify(a)), "diverged");
});

test("needsRefresh: within 10 days or unknown", () => {
  const cfg = (exp: string | null) => ({ userId: "1", token: "made-up", api: "https://graph.example/v1", tokenExpiresAt: exp, file: "/dev/null" });
  const now = new Date("2026-10-22T00:00:00Z");
  assert.equal(needsRefresh(cfg("2026-12-01T00:00:00Z"), now), false);
  assert.equal(needsRefresh(cfg("2026-10-31T00:00:00Z"), now), true);
  assert.equal(needsRefresh(cfg(null), now), true);
  assert.equal(needsRefresh(cfg("soon"), now), true);
});
