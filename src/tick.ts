// One run of the publishing queue, with the bucket as the only source of
// truth, so it works on a machine without the post folders: list
// <prefix>/*/post.json, take the oldest queued post dated today or earlier,
// hold it with a <prefix>/<post>/.publishing marker, publish it by its public
// frame URLs and write post.json back after every step. At most one post per
// run; Instagram allows 25 a day, the photographer sets the day and time of each post.

import type { Ig } from "./instagram.ts";
import { addEvent, normalize, POST_DIR_RE, type Post } from "./post.ts";
import { checkCaption } from "./checks.ts";
import { preflight, publish } from "./publish.ts";
import type { S3Client } from "./s3.ts";
import { dueEntries, failuresSinceScheduled, formatLocal, isMissed, lockState, MAX_FAILURES, parseMarker, type Entry } from "./schedule.ts";
import { objectKey, type Storage } from "./storage.ts";
import type { Sleep } from "./instagram.ts";

export interface BucketEntry extends Entry {
  text: string;
  lastModified: string;
}

export async function listBucketPosts(client: S3Client, prefix: string, log: (m: string) => void): Promise<BucketEntry[]> {
  const objects = await client.list(`${prefix}/`);
  const re = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/([^/]+)/post\\.json$`);
  const out: BucketEntry[] = [];
  for (const o of objects) {
    const dir = re.exec(o.key)?.[1];
    if (!dir || !POST_DIR_RE.test(dir)) continue;
    const body = await client.get(o.key);
    if (body === null) continue;
    const text = body.toString("utf8");
    try {
      out.push({ dir, post: normalize(JSON.parse(text), dir), text, lastModified: o.lastModified });
    } catch (e) {
      log(`${o.key}: not JSON (${(e as Error).message}), skipped`);
    }
  }
  return out.sort((a, b) => a.dir.localeCompare(b.dir));
}

export function postJson(post: Post): string {
  return JSON.stringify(post, null, 2) + "\n";
}

export interface TickDeps {
  client: S3Client;
  prefix: string;
  ig: Ig;
  storage: Storage;
  log: (msg: string) => void;
  out: (msg: string) => void;
  now: () => Date;
  host: string;
  pid: number;
  dryRun: boolean;
  sleep: Sleep;
}

export interface TickResult {
  ok: boolean;
  published: string | null;
}

async function saveWithRetry(deps: TickDeps, key: string, post: Post): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await deps.client.put(key, postJson(post), "application/json");
      return;
    } catch (e) {
      if (attempt >= 3) throw e;
      deps.log(`post.json not written (${(e as Error).message}), attempt ${attempt + 1}`);
      await deps.sleep(2000 * attempt);
    }
  }
}

/** A post whose time is over by more than an hour never goes out by itself: approved again, `missed` in its history. */
async function setAside(deps: TickDeps, e: BucketEntry, at: Date): Promise<void> {
  if (!deps.dryRun) {
    // the laptop may have dated it again meanwhile, another run may still hold it
    const key = (file: string) => objectKey(deps.prefix, e.dir, file);
    if (lockState(parseMarker((await deps.client.get(key(".publishing")))?.toString("utf8") ?? null), at) === "held") return;
    const fresh = await deps.client.get(key("post.json"));
    if (fresh === null) return;
    const post = normalize(JSON.parse(fresh.toString("utf8")), e.dir);
    if (!isMissed(post, at)) return;
    post.status = "approved";
    addEvent(post, "missed", { by: deps.host, publish_at: post.publish_at });
    await saveWithRetry(deps, key("post.json"), post);
  }
  deps.out(`tick: ${e.dir} missed its time (${formatLocal(String(e.post.publish_at))}), ${deps.dryRun ? "would be taken" : "taken"} off the queue: the photographer chooses a new one`);
}

export async function tick(deps: TickDeps): Promise<TickResult> {
  const at = deps.now();
  const entries = await listBucketPosts(deps.client, deps.prefix, deps.log);
  const missed = entries.filter((e) => isMissed(e.post, at));
  for (const e of missed) await setAside(deps, e, at);
  const due = dueEntries(entries, at);
  if (!due.length) return { ok: !missed.length, published: null };
  const { dir } = due[0];
  if (due.length > 1) deps.log(`due for publishing ${due.length}: ${due.map((e) => e.dir).join(", ")}; this run takes only ${dir}`);
  const key = (file: string) => objectKey(deps.prefix, dir, file);

  const marker = parseMarker((await deps.client.get(key(".publishing")))?.toString("utf8") ?? null);
  const lock = lockState(marker, at);
  if (lock === "held") {
    deps.out(`tick: ${dir} held by another run (${marker!.host}, since ${marker!.at}); waiting for the next one`);
    return { ok: true, published: null };
  }
  if (lock === "stale") deps.log(`.publishing marker from ${marker!.host} (${marker!.at || "no date"}) older than 30 minutes: the last run crashed, going on`);

  const captionBuf = await deps.client.get(key(due[0].post.caption_file || "caption.txt"));
  const caption = captionBuf === null ? null : captionBuf.toString("utf8").replace(/\s+$/, "");
  const captionErrors = checkCaption(caption).errors;

  if (deps.dryRun) {
    const pf = await preflight(due[0].post, captionErrors, { ig: deps.ig, storage: deps.storage, log: deps.log, save: async () => {} }, "queued");
    for (const p of pf.problems) deps.out(`  REFUSED: ${p}`);
    deps.out(`tick --dry-run: ${dir} (${formatLocal(String(due[0].post.publish_at))}) — ${pf.ok ? "ok to publish" : "publishing refused"}; nothing created`);
    return { ok: pf.ok, published: null };
  }

  await deps.client.put(key(".publishing"), JSON.stringify({ at: at.toISOString(), host: deps.host, pid: deps.pid }) + "\n", "application/json");
  try {
    // re-read under the marker: the laptop may have unscheduled it meanwhile
    const fresh = await deps.client.get(key("post.json"));
    if (fresh === null) throw new Error(`${key("post.json")} is gone`);
    const post = normalize(JSON.parse(fresh.toString("utf8")), dir);
    if (post.status !== "queued" || post.instagram?.media_id) {
      deps.out(`tick: ${dir} already ${post.status}, skipping`);
      return { ok: true, published: null };
    }
    const save = (p: Post) => saveWithRetry(deps, key("post.json"), p);
    const pdeps = { ig: deps.ig, storage: deps.storage, log: deps.log, save };
    const pf = await preflight(post, captionErrors, pdeps, "queued");
    if (!pf.ok) {
      for (const p of pf.problems) deps.out(`  REFUSED: ${p}`);
      post.status = "approved";
      addEvent(post, "tick_refused", { by: deps.host, problems: pf.problems });
      await save(post);
      deps.out(`tick: ${dir} taken off the queue (status approved), the reasons are in history`);
      return { ok: false, published: null };
    }
    addEvent(post, "publish_started", { by: deps.host });
    await save(post);
    try {
      await publish(post, caption as string, pdeps);
    } catch (e) {
      deps.out(`  ERROR: ${(e as Error).message}`);
      if (failuresSinceScheduled(post) >= MAX_FAILURES) {
        post.status = "approved";
        addEvent(post, "unqueued", { by: deps.host, reason: `${MAX_FAILURES} failures in a row` });
        await save(post);
        deps.out(`tick: ${dir} — ${MAX_FAILURES} failures in a row, taken off the queue (status approved)`);
      } else deps.out(`tick: ${dir} — failed, retry on the next run`);
      return { ok: false, published: null };
    }
    deps.out(`tick: published ${dir}: ${post.instagram?.media_id} ${post.instagram?.permalink ?? "(permalink not received)"}`);
    return { ok: true, published: dir };
  } finally {
    await deps.client.remove(key(".publishing")).catch((e: Error) => deps.log(`.publishing marker not removed: ${e.message}`));
  }
}
