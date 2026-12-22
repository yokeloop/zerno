// The publishing queue as pure functions: a local date and time in
// Asia/Bangkok to a UTC instant and back, which queued post is due, how late
// it is, whether the `.publishing` marker of another run still holds, and
// which of two copies of post.json is newer.

import type { Post } from "./post.ts";

export const TZ = "Asia/Bangkok";
// the usual time of a post, taken when none is named; the dotfiles timer
// photo-post-tick.timer on dirac looks at the queue every ten minutes
export const PUBLISH_TIME = "16:20";
export const LOCK_MS = 30 * 60_000;
export const LATE_MS = 36 * 3_600_000;
export const MAX_FAILURES = 3;
export const RETRY_MS = 3_600_000;

function offsetMs(at: number, tz: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(new Date(at))
      .map((p) => [p.type, p.value]),
  );
  const wall = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
  return wall - Math.floor(at / 1000) * 1000;
}

export function parseTime(time: string): [number, number] {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!m) throw new Error(`time "${time}": need HH:MM`);
  return [Number(m[1]), Number(m[2])];
}

// "2026-10-22" + "16:20" in tz → "2026-10-22T09:20:00Z"
export function zonedToUtc(date: string, time: string, tz = TZ): string {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!d) throw new Error(`date "${date}": need YYYY-MM-DD`);
  const [h, mi] = parseTime(time);
  const wall = Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]), h, mi);
  const check = new Date(wall);
  if (check.getUTCMonth() !== Number(d[2]) - 1 || check.getUTCDate() !== Number(d[3])) throw new Error(`date "${date}" does not exist`);
  let at = wall - offsetMs(wall, tz);
  at = wall - offsetMs(at, tz);
  return new Date(at).toISOString().replace(/\.\d{3}Z$/, "Z");
}

// "2026-10-22T09:20:00Z" → "2026-10-22 16:20"
export function formatLocal(iso: string, tz = TZ): string {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return iso;
  const local = new Date(at + offsetMs(at, tz));
  return local.toISOString().slice(0, 16).replace("T", " ");
}

export interface Entry {
  dir: string;
  post: Post;
}

// due once its publish_at has come; after a failure it waits an hour, so three
// failures in a row span hours and not one short outage
export function isDue(post: Post, at: Date): boolean {
  if (post.status !== "queued" || post.instagram?.media_id) return false;
  const when = Date.parse(String(post.publish_at ?? ""));
  if (Number.isNaN(when)) return false;
  const last = post.history?.at(-1);
  if (last?.event === "publish_failed" && at.getTime() - Date.parse(last.at) < RETRY_MS) return false;
  return when <= at.getTime();
}

// oldest publish_at first; the number breaks a tie. One post a day in
// Asia/Bangkok: nothing is due on a day that already has one
export function dueEntries(entries: Entry[], at: Date): Entry[] {
  const day = (iso: string) => formatLocal(iso).slice(0, 10);
  if (entries.some((e) => e.post.instagram?.published_at && day(e.post.instagram.published_at) === day(at.toISOString()))) return [];
  return entries
    .filter((e) => isDue(e.post, at))
    .sort((a, b) => Date.parse(String(a.post.publish_at)) - Date.parse(String(b.post.publish_at)) || a.dir.localeCompare(b.dir));
}

export function lateHours(post: Post, at: Date): number {
  return Math.floor((at.getTime() - Date.parse(String(post.publish_at))) / 3_600_000);
}

export function isLate(post: Post, at: Date): boolean {
  return at.getTime() - Date.parse(String(post.publish_at)) > LATE_MS;
}

export interface Marker {
  at: string;
  host: string;
  pid: number;
}

export type LockState = "free" | "held" | "stale";

export function lockState(marker: Marker | null, at: Date): LockState {
  if (!marker) return "free";
  const since = Date.parse(marker.at);
  if (Number.isNaN(since)) return "stale";
  return at.getTime() - since < LOCK_MS ? "held" : "stale";
}

export function parseMarker(text: string | null): Marker | null {
  if (text === null) return null;
  try {
    const m = JSON.parse(text);
    return { at: String(m.at ?? ""), host: String(m.host ?? "?"), pid: Number(m.pid ?? 0) };
  } catch {
    return { at: "", host: "?", pid: 0 };
  }
}

// failures since the post was last put in the queue
export function failuresSinceScheduled(post: Post): number {
  let n = 0;
  for (let i = post.history.length - 1; i >= 0; i--) {
    const ev = post.history[i].event;
    if (ev === "scheduled") break;
    if (ev === "publish_failed") n++;
  }
  return n;
}

export function lastEventAt(post: { history?: Array<{ at: string }> }): string {
  return post.history?.at(-1)?.at ?? "";
}

export type Fresher = "bucket" | "local" | "same" | "diverged";

// copies are compared by the time of their last history event: every command
// that changes post.json appends one
export function fresher(bucket: Post, bucketText: string, local: Post, localText: string): Fresher {
  const b = lastEventAt(bucket);
  const l = lastEventAt(local);
  if (b > l) return "bucket";
  if (l > b) return "local";
  return bucketText.trim() === localText.trim() || JSON.stringify(bucket) === JSON.stringify(local) ? "same" : "diverged";
}
