// One run of the publishing queue, with the bucket as the only source of
// truth, so it works on a machine without the post folders: list
// <prefix>/*/post.json, take the oldest queued post dated today or earlier,
// hold it with a <prefix>/<post>/.publishing marker, publish it by its public
// frame URLs and write post.json back after every step. At most one post per
// run; Instagram allows 25 a day, the queue is one a day.

import type { Ig } from "./instagram.ts";
import { addEvent, normalize, POST_DIR_RE, type Post } from "./post.ts";
import { checkCaption } from "./checks.ts";
import { preflight, publish } from "./publish.ts";
import type { S3Client } from "./s3.ts";
import { dueEntries, failuresSinceScheduled, formatLocal, isLate, lateHours, lockState, MAX_FAILURES, parseMarker, type Entry } from "./schedule.ts";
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
      log(`${o.key}: не JSON (${(e as Error).message}), пропущен`);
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
      deps.log(`post.json не записан (${(e as Error).message}), попытка ${attempt + 1}`);
      await deps.sleep(2000 * attempt);
    }
  }
}

export async function tick(deps: TickDeps): Promise<TickResult> {
  const at = deps.now();
  const entries = await listBucketPosts(deps.client, deps.prefix, deps.log);
  const due = dueEntries(entries, at);
  if (!due.length) return { ok: true, published: null };
  const { dir } = due[0];
  if (due.length > 1) deps.log(`к публикации ${due.length}: ${due.map((e) => e.dir).join(", ")}; за этот запуск — только ${dir}`);
  const key = (file: string) => objectKey(deps.prefix, dir, file);

  const marker = parseMarker((await deps.client.get(key(".publishing")))?.toString("utf8") ?? null);
  const lock = lockState(marker, at);
  if (lock === "held") {
    deps.out(`tick: ${dir} занят другим запуском (${marker!.host}, с ${marker!.at}); жду следующего`);
    return { ok: true, published: null };
  }
  if (lock === "stale") deps.log(`метка .publishing от ${marker!.host} (${marker!.at || "без даты"}) старше 30 минут: прошлый запуск упал, продолжаю`);

  const captionBuf = await deps.client.get(key(due[0].post.caption_file || "caption.txt"));
  const caption = captionBuf === null ? null : captionBuf.toString("utf8").replace(/\s+$/, "");
  const captionErrors = checkCaption(caption).errors;

  if (deps.dryRun) {
    const pf = await preflight(due[0].post, captionErrors, { ig: deps.ig, storage: deps.storage, log: deps.log, save: async () => {} }, "queued");
    for (const p of pf.problems) deps.out(`  ОТКАЗ: ${p}`);
    const late = isLate(due[0].post, at) ? `, опоздание ${lateHours(due[0].post, at)} ч` : "";
    deps.out(`tick --dry-run: ${dir} (${formatLocal(String(due[0].post.publish_at))}${late}) — ${pf.ok ? "можно публиковать" : "публиковать нельзя"}; ничего не создано`);
    return { ok: pf.ok, published: null };
  }

  await deps.client.put(key(".publishing"), JSON.stringify({ at: at.toISOString(), host: deps.host, pid: deps.pid }) + "\n", "application/json");
  try {
    // re-read under the marker: the laptop may have unscheduled it meanwhile
    const fresh = await deps.client.get(key("post.json"));
    if (fresh === null) throw new Error(`${key("post.json")} пропал`);
    const post = normalize(JSON.parse(fresh.toString("utf8")), dir);
    if (post.status !== "queued" || post.instagram?.media_id) {
      deps.out(`tick: ${dir} уже ${post.status}, пропускаю`);
      return { ok: true, published: null };
    }
    const save = (p: Post) => saveWithRetry(deps, key("post.json"), p);
    const pdeps = { ig: deps.ig, storage: deps.storage, log: deps.log, save };
    const pf = await preflight(post, captionErrors, pdeps, "queued");
    if (!pf.ok) {
      for (const p of pf.problems) deps.out(`  ОТКАЗ: ${p}`);
      post.status = "approved";
      addEvent(post, "tick_refused", { by: deps.host, problems: pf.problems });
      await save(post);
      deps.out(`tick: ${dir} снят с очереди (status approved), причины — в history`);
      return { ok: false, published: null };
    }
    const late = isLate(post, at) ? lateHours(post, at) : 0;
    if (late) deps.out(`tick: ${dir} опаздывает на ${late} ч (publish_at ${post.publish_at}), публикую`);
    addEvent(post, "publish_started", { by: deps.host, ...(late ? { late_hours: late } : {}) });
    await save(post);
    try {
      await publish(post, caption as string, pdeps);
    } catch (e) {
      deps.out(`  ОШИБКА: ${(e as Error).message}`);
      if (failuresSinceScheduled(post) >= MAX_FAILURES) {
        post.status = "approved";
        addEvent(post, "unqueued", { by: deps.host, reason: `${MAX_FAILURES} сбоя подряд` });
        await save(post);
        deps.out(`tick: ${dir} — ${MAX_FAILURES} сбоя подряд, снят с очереди (status approved)`);
      } else deps.out(`tick: ${dir} — сбой, повтор на следующем запуске`);
      return { ok: false, published: null };
    }
    deps.out(`tick: опубликован ${dir}: ${post.instagram?.media_id} ${post.instagram?.permalink ?? "(permalink не получен)"}`);
    return { ok: true, published: dir };
  } finally {
    await deps.client.remove(key(".publishing")).catch((e: Error) => deps.log(`метка .publishing не снята: ${e.message}`));
  }
}
