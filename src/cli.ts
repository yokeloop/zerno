// Prepare and publish photo posts to Instagram. A post is a folder
// <NNN>-<slug>/ under PHOTO_POST_ROOT (~/Pictures/export/instagram) with
// NN-<name>.jpg frames, caption.txt and post.json; its mirror in the bucket is
// photo/posts/<NNN>-<slug>/, read by Instagram through the public base.
//
// Secrets: ~/.config/photo-post/s3.env and ig.env (PHOTO_POST_CONFIG to
// override), never printed. The queue: schedule puts an approved post in the
// bucket as queued with publish_at, and `tick` (a systemd timer on another
// machine) publishes it from the bucket alone; pull brings its post.json back.
// Threads come later: post.json keeps a `threads` key at null for it.

import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";
import { checkCaption, checkPost, captionLength, hashtags, mb } from "./checks.ts";
import { bucketPrefix, loadIg, loadS3, postsRoot } from "./config.ts";
import { fetchApi, realSleep, type Ig } from "./instagram.ts";
import {
  addEvent,
  dirName,
  emptyPost,
  folderFrames,
  hasPost,
  listPostDirs,
  nextNumber,
  normalize,
  postPath,
  readCaption,
  readPost,
  resolvePost,
  writePost,
  type Post,
} from "./post.ts";
import { preflight, publish } from "./publish.ts";
import { PUBLISH_TIME, TZ, formatLocal, fresher, lockState, parseMarker, zonedToUtc } from "./schedule.ts";
import type { S3Client } from "./s3.ts";
import { bucketClient, contentType, objectKey, publicUrl, s3Storage, verifyUrls, type Storage } from "./storage.ts";
import { listBucketPosts, tick } from "./tick.ts";
import { daysLeft, needsRefresh, refreshAndSave } from "./token.ts";

export { daysLeft };

const HELP: Record<string, string> = {
  "": `photo-post — посты с фотографиями в Instagram через Graph API

  photo-post new <slug> [--series <имя>]     новая папка NNN-<slug> и post.json (draft)
  photo-post check <post>                     кадры, подпись, post.json по пределам Instagram
  photo-post upload <post>                    кадры, caption.txt, post.json в бакет; urls в post.json
  photo-post preview <post>                   что уйдёт в Instagram + контактный лист preview.jpg
  photo-post approve <post>                   status approved — только после слова инженера
  photo-post publish <post> [--dry-run]       публикация; --dry-run проверяет всё, контейнеров не создаёт
  photo-post schedule <post> <YYYY-MM-DD>     в очередь: approved → queued на этот день (Asia/Bangkok)
  photo-post unschedule <post>                из очереди: queued → approved
  photo-post queue                            очередь: approved и queued, локально и в бакете
  photo-post tick [--dry-run]                 опубликовать один пост из бакета с датой сегодня или раньше (таймер)
  photo-post pull                             post.json из бакета в папки, где копия бакета новее
  photo-post status [<post>]                  таблица постов или один пост
  photo-post refresh-token [--check]          продлить токен (--check: сколько дней осталось)

<post> — путь к папке, NNN или NNN-slug. Подробно: photo-post <команда> --help
Окружение: PHOTO_POST_ROOT (папки постов), PHOTO_POST_CONFIG (s3.env, ig.env), PHOTO_POST_PREFIX (posts),
PHOTO_POST_HOST (имя машины в history), PHOTO_POST_MAX_WIDTH (только для пробы размера: снять предел ширины 1440)`,
  new: `photo-post new <slug> [--series <имя>]

Номер — наибольший NNN в папке постов + 1. Если папка NNN-<slug> уже есть, а post.json
в ней нет, post.json пишется для неё с её номером (так заводятся посты, собранные руками).`,
  check: `photo-post check <post>

Кадры NN-<имя>.jpg (1–10, JPEG, до 8 MB, ширина 320–1440, соотношение 4:5 … 1.91:1),
подпись (до 2200 знаков, до 30 хештегов), поля post.json. Код выхода 1 при ошибке.`,
  upload: `photo-post upload <post>

Для draft сначала обновляет frames по папке. Кладёт кадры, caption.txt и post.json в
<S3_BUCKET>/<PHOTO_POST_PREFIX>/<NNN-slug>/, проверяет HEAD каждого кадра по публичному
адресу (200 + image/jpeg), записывает urls и кладёт post.json ещё раз.`,
  preview: `photo-post preview <post>

Номер, статус, кадры с публичными адресами и размерами, подпись как есть, число знаков
и хештегов. Строит preview.jpg в папке поста (montage); в бакет он не уходит.`,
  approve: `photo-post approve <post>

draft → approved, событие в history, post.json снова в бакет. Требует чистый check и
загруженные urls. Запускает ведущий чат только после слова инженера.`,
  publish: `photo-post publish <post> [--dry-run]

Отказ, если status не approved, есть instagram.media_id, нет urls или адрес не отвечает,
check с ошибками, квота исчерпана. --dry-run делает все эти проверки и не создаёт
контейнеров. Иначе: контейнеры → FINISHED → media_publish → permalink; post.json
(status published, instagram, history) локально и в бакете. При сбое id контейнеров и
ошибка остаются в history, код выхода 1.`,
  schedule: `photo-post schedule <post> <YYYY-MM-DD>

Только для approved. Дата — по Asia/Bangkok; время задаёт только photo-post-tick.timer
(раз в день в 16:20), в post.json publish_at — эта дата в 16:20 в UTC, status queued и
событие scheduled. Кадры должны
уже лежать в бакете (HEAD каждого публичного адреса: 200 + image/jpeg). В бакет уходят
caption.txt и post.json. Отказ, если копия post.json в бакете новее локальной (pull).`,
  unschedule: `photo-post unschedule <post>

queued → approved, publish_at null, событие unscheduled, post.json в бакет. Отказ, если в
бакете пост уже не queued (сначала pull) или его прямо сейчас публикует tick.`,
  queue: `photo-post queue

Посты approved и queued: статус и время (Asia/Bangkok) локально и в бакете.`,
  tick: `photo-post tick [--dry-run]

Для таймера на машине без папок постов: читает только бакет. Берёт самый старый queued
пост с датой сегодня или раньше (не больше одного за запуск; нет такого — молча выход 0), ставит метку
<post>/.publishing (другой запуск моложе 30 минут — ждать), публикует по публичным адресам
кадров и пишет post.json обратно в бакет после каждого шага. Опоздание больше 36 часов —
публикует и пишет об этом. Отказ проверки — status approved и tick_refused в history;
три сбоя подряд — тоже approved. Перед публикацией продлевает токен, если до
IG_TOKEN_EXPIRES_AT меньше 10 дней (или срок неизвестен). --dry-run: только проверки,
ничего не пишет и не создаёт. Код выхода 1 при сбое.`,
  pull: `photo-post pull

Для каждого поста в бакете, у которого есть локальная папка: если в копии бакета
последнее событие history позже локального, локальный post.json заменяется копией бакета.`,
  status: `photo-post status [<post>]

Без аргумента — таблица: номер, slug, статус, кадров, permalink. С аргументом — один пост.`,
  "refresh-token": `photo-post refresh-token [--check]

--check: сколько дней осталось по IG_TOKEN_EXPIRES_AT в ig.env. Без флага: обмен
токена (ему должно быть не меньше 24 часов), ig.env переписывается целиком через
временный файл (mode 600) с новыми IG_TOKEN и IG_TOKEN_EXPIRES_AT.`,
};

const log = (msg: string) => console.error(`  · ${msg}`);

function fail(msg: string, code = 1): never {
  console.error(`photo-post: ${msg}`);
  process.exit(code);
}

function needPost(ref: string | undefined, cmd: string): string {
  if (!ref) fail(`нужен <post>\n\n${HELP[cmd]}`, 2);
  return resolvePost(postsRoot(), ref);
}

function printReport(r: { errors: string[]; warnings: string[] }): void {
  for (const w of r.warnings) console.log(`  предупреждение: ${w}`);
  for (const e of r.errors) console.log(`  ОШИБКА: ${e}`);
}

function runCheck(dir: string, post: Post) {
  let caption: string | null = null;
  try {
    caption = readCaption(dir, post);
  } catch {
    caption = null;
  }
  return checkPost(dir, basename(dir), post, caption);
}

function cmdNew(slug: string | undefined, series: string | undefined): void {
  if (!slug) fail(`нужен <slug>\n\n${HELP.new}`, 2);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) fail(`slug «${slug}»: только a-z, 0-9 и дефисы`, 2);
  const root = postsRoot();
  const existing = listPostDirs(root).find((d) => d.slice(4) === slug);
  let dir: string;
  let number: string;
  if (existing) {
    dir = join(root, existing);
    if (hasPost(dir)) fail(`${dir}/post.json уже есть`);
    number = existing.slice(0, 3);
  } else {
    number = nextNumber(root);
    dir = join(root, `${number}-${slug}`);
    mkdirSync(dir, { recursive: true });
  }
  const post = emptyPost(number, slug, series ?? null);
  post.frames = folderFrames(dir).frames;
  addEvent(post, "created", existing ? { adopted: true } : {});
  writePost(dir, post);
  console.log(`${dir}/post.json: ${number}-${slug}, draft, кадров ${post.frames.length}`);
}

function cmdCheck(dir: string): boolean {
  const post = readPost(dir);
  const r = runCheck(dir, post);
  console.log(`${dirName(post)}: ${post.status}, кадров ${r.frames.length}`);
  for (const f of r.frames) console.log(`  ${f.name}  ${f.width}x${f.height}  ${f.colorspace}  ${mb(f.bytes)}`);
  if (r.caption !== null) console.log(`  подпись: ${captionLength(r.caption)}/2200 знаков, хештегов ${hashtags(r.caption).length}/30`);
  printReport(r);
  console.log(r.errors.length ? `ошибок: ${r.errors.length}` : "check: ок");
  return r.errors.length === 0;
}

async function putPostJson(storage: Storage, dir: string, post: Post): Promise<void> {
  await storage.put(join(dir, "post.json"), objectKey(bucketPrefix(), dirName(post), "post.json"), contentType("post.json"));
}

async function cmdUpload(dir: string): Promise<boolean> {
  const post = readPost(dir);
  if (post.status !== "draft") fail(`status ${post.status}: upload только для draft — кадры после согласования не меняются`);
  post.frames = folderFrames(dir).frames;
  const r = runCheck(dir, post);
  if (r.errors.length) {
    printReport(r);
    fail("check с ошибками, upload не начат");
  }
  const s3 = loadS3();
  const storage = s3Storage(s3);
  const prefix = bucketPrefix();
  const files = [...post.frames, post.caption_file];
  for (const f of files) {
    const key = objectKey(prefix, dirName(post), f);
    await storage.put(join(dir, f), key, contentType(f));
    console.log(`  ${s3.bucket}/${key}`);
  }
  const urls = post.frames.map((f) => publicUrl(s3, objectKey(prefix, dirName(post), f)));
  const problems = await verifyUrls(storage, urls);
  if (problems.length) {
    for (const p of problems) console.log(`  ОШИБКА: ${p}`);
    fail("публичные адреса не отвечают, urls не записаны");
  }
  post.urls = urls;
  addEvent(post, "uploaded", { bucket: s3.bucket, prefix: `${prefix}/${dirName(post)}`, frames: post.frames.length });
  writePost(dir, post);
  await putPostJson(storage, dir, post);
  console.log(`  ${s3.bucket}/${objectKey(prefix, dirName(post), "post.json")}`);
  console.log(`upload: ок, ${urls.length} кадров отвечают 200 image/jpeg`);
  return true;
}

function cmdPreview(dir: string): boolean {
  const post = readPost(dir);
  const caption = readCaption(dir, post);
  const { frames } = folderFrames(dir);
  console.log(`пост ${post.number} — ${post.slug}${post.series ? ` (${post.series})` : ""}`);
  console.log(`статус: ${post.status}`);
  console.log(`кадры (${frames.length}):`);
  frames.forEach((f, i) => {
    const url = post.urls?.[post.frames.indexOf(f)] ?? "не загружен";
    console.log(`  ${String(i + 1).padStart(2)}. ${f}  ${mb(statSync(join(dir, f)).size)}  ${url}`);
    const alt = post.alt_text?.[f];
    if (alt) console.log(`      alt: ${alt}`);
  });
  console.log("подпись:\n-----");
  console.log(caption);
  console.log("-----");
  console.log(`знаков ${captionLength(caption)}/2200, хештегов ${hashtags(caption).length}/30`);
  const sheet = join(dir, "preview.jpg");
  const cols = String(Math.min(frames.length, 5));
  execFileSync(
    "montage",
    [...frames.map((f) => join(dir, f)), "-tile", `${cols}x`, "-geometry", "360x360+6+6", "-background", "#1a1a1a", "-quality", "85", sheet],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
  console.log(`контактный лист: ${sheet}`);
  return true;
}

async function cmdApprove(dir: string): Promise<boolean> {
  const post = readPost(dir);
  if (post.status !== "draft") fail(`status ${post.status}, approve только из draft`);
  const r = runCheck(dir, post);
  if (r.errors.length || r.warnings.some((w) => w.startsWith("frames"))) {
    printReport(r);
    fail("check не чистый, approve не сделан");
  }
  if (!post.urls) fail("urls нет: сначала upload, чтобы согласовать то, что лежит в бакете");
  post.status = "approved";
  addEvent(post, "approved");
  writePost(dir, post);
  await putPostJson(s3Storage(loadS3()), dir, post);
  console.log(`${dirName(post)}: approved`);
  return true;
}

function makeIg(): Ig {
  return { cfg: loadIg(), api: fetchApi, sleep: realSleep, log };
}

async function cmdPublish(dir: string, dryRun: boolean): Promise<boolean> {
  const post = readPost(dir);
  const r = runCheck(dir, post);
  printReport({ errors: [], warnings: r.warnings });
  const storage = s3Storage(loadS3());
  const ig = makeIg();
  const deps = {
    ig,
    storage,
    log,
    save: async (p: Post) => writePost(dir, p),
  };
  const pf = await preflight(post, r.errors, deps);
  if (pf.quota) console.log(`  квота: ${pf.quota.usage}/${pf.quota.total ?? "?"} за 24 часа`);
  if (!pf.ok) {
    for (const p of pf.problems) console.log(`  ОТКАЗ: ${p}`);
    console.log(dryRun ? "publish --dry-run: публиковать нельзя" : "publish: не начат");
    return false;
  }
  const kind = post.frames.length === 1 ? "одиночный кадр" : `карусель из ${post.frames.length}`;
  if (dryRun) {
    console.log(`  ${post.urls!.length} адресов отвечают 200 image/jpeg`);
    console.log(`publish --dry-run: ок — ${dirName(post)}, ${kind}; контейнеры не создавались`);
    return true;
  }
  const caption = readCaption(dir, post);
  let ok = true;
  try {
    await publish(post, caption, deps);
    console.log(`опубликован: ${post.instagram?.media_id} ${post.instagram?.permalink ?? "(permalink не получен)"}`);
  } catch (e) {
    ok = false;
    console.log(`  ОШИБКА: ${(e as Error).message}`);
    console.log("publish: сбой, id контейнеров и ошибка — в history");
  }
  try {
    await putPostJson(storage, dir, post);
  } catch (e) {
    ok = false;
    console.log(`  post.json в бакет не ушёл: ${(e as Error).message}`);
  }
  return ok;
}

function cmdStatus(ref: string | undefined): boolean {
  const root = postsRoot();
  if (ref) {
    const dir = resolvePost(root, ref);
    const p = readPost(dir);
    console.log(JSON.stringify({ ...p, history: p.history.slice(-10) }, null, 2));
    return true;
  }
  const rows = listPostDirs(root).map((d) => {
    const dir = join(root, d);
    if (!hasPost(dir)) return [d.slice(0, 3), d.slice(4), "—", String(folderFrames(dir).frames.length), "нет post.json"];
    try {
      const p = readPost(dir);
      return [p.number, p.slug, p.status, String(p.frames.length), p.instagram?.permalink ?? ""];
    } catch (e) {
      return [d.slice(0, 3), d.slice(4), "?", "", (e as Error).message];
    }
  });
  const head = ["номер", "slug", "статус", "кадров", "permalink"];
  const width = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  for (const r of [head, ...rows]) console.log(r.map((c, i) => (i === r.length - 1 ? c : c.padEnd(width[i]))).join("  "));
  return true;
}

async function cmdRefresh(check: boolean): Promise<boolean> {
  const cfg = loadIg();
  if (check) {
    if (!cfg.tokenExpiresAt) {
      console.log("срок токена неизвестен: IG_TOKEN_EXPIRES_AT в ig.env нет (появится после первого refresh-token)");
      return true;
    }
    if (Number.isNaN(Date.parse(cfg.tokenExpiresAt))) fail("IG_TOKEN_EXPIRES_AT в ig.env — не дата");
    const left = daysLeft(cfg.tokenExpiresAt);
    console.log(`токен действует до ${cfg.tokenExpiresAt}, осталось дней: ${left}`);
    return left > 0;
  }
  const expiresAt = await refreshAndSave({ cfg, api: fetchApi, sleep: realSleep, log });
  console.log(`токен продлён до ${expiresAt}; ${cfg.file} переписан`);
  return true;
}

interface BucketCopy {
  post: Post;
  text: string;
}

async function bucketCopy(client: S3Client, post: Post): Promise<BucketCopy | null> {
  const buf = await client.get(objectKey(bucketPrefix(), dirName(post), "post.json"));
  if (!buf) return null;
  const text = buf.toString("utf8");
  return { post: normalize(JSON.parse(text), dirName(post)), text };
}

function refuseIfBucketNewer(dir: string, local: Post, remote: BucketCopy | null): void {
  if (!remote) return;
  const f = fresher(remote.post, remote.text, local, readFileSync(postPath(dir), "utf8"));
  if (f === "bucket" || f === "diverged")
    fail(`копия post.json в бакете ${f === "bucket" ? "новее локальной" : "расходится с локальной"} (в бакете status ${remote.post.status}): сначала photo-post pull`);
}

async function cmdSchedule(dir: string, date: string | undefined, extra: string | undefined): Promise<boolean> {
  if (!date) fail(`нужна дата\n\n${HELP.schedule}`, 2);
  if (extra) fail(`лишний аргумент «${extra}»: время задаёт только photo-post-tick.timer (${PUBLISH_TIME} ${TZ})`, 2);
  const publishAt = zonedToUtc(date, PUBLISH_TIME);
  const post = readPost(dir);
  if (post.status !== "approved") fail(`status ${post.status}, schedule только для approved`);
  if (!post.urls || post.urls.length !== post.frames.length) fail("urls нет или их число не равно числу кадров: сначала upload");
  const cr = checkCaption(readCaption(dir, post));
  if (cr.errors.length) {
    printReport(cr);
    fail("подпись с ошибками, в очередь не поставлен");
  }
  const s3 = loadS3();
  const client = bucketClient(s3);
  const storage = s3Storage(s3, client);
  refuseIfBucketNewer(dir, post, await bucketCopy(client, post));
  const problems = await verifyUrls(storage, post.urls);
  if (problems.length) {
    for (const p of problems) console.log(`  ОШИБКА: ${p}`);
    fail("кадры в бакете не отвечают по публичным адресам, в очередь не поставлен");
  }
  const today = formatLocal(new Date().toISOString()).slice(0, 10);
  if (date < today) console.log(`  предупреждение: ${date} уже прошло — пост уйдёт на ближайшем tick`);
  else if (date === today && Date.parse(publishAt) <= Date.now())
    console.log(`  предупреждение: таймер сегодня уже сработал в ${PUBLISH_TIME} — пост уйдёт завтра в ${PUBLISH_TIME} или при ручном photo-post tick`);
  post.status = "queued";
  post.publish_at = publishAt;
  addEvent(post, "scheduled", { publish_at: publishAt, local: `${date} ${PUBLISH_TIME} ${TZ}` });
  writePost(dir, post);
  await storage.put(join(dir, post.caption_file), objectKey(bucketPrefix(), dirName(post), post.caption_file), contentType(post.caption_file));
  await putPostJson(storage, dir, post);
  console.log(`${dirName(post)}: queued на ${formatLocal(publishAt)} ${TZ} (${publishAt}); caption.txt и post.json в бакете`);
  return true;
}

async function cmdUnschedule(dir: string): Promise<boolean> {
  const post = readPost(dir);
  if (post.status !== "queued") fail(`status ${post.status}, unschedule только для queued`);
  const s3 = loadS3();
  const client = bucketClient(s3);
  const remote = await bucketCopy(client, post);
  if (remote && remote.post.status !== "queued") fail(`в бакете status ${remote.post.status}: сначала photo-post pull`);
  refuseIfBucketNewer(dir, post, remote);
  const marker = parseMarker((await client.get(objectKey(bucketPrefix(), dirName(post), ".publishing")))?.toString("utf8") ?? null);
  const lock = lockState(marker, new Date());
  if (lock === "held") fail(`пост публикует tick (${marker!.host}, с ${marker!.at}): подожди и сделай pull`);
  if (lock === "stale") console.log(`  предупреждение: старая метка .publishing от ${marker!.host} — прошлый tick упал`);
  post.status = "approved";
  post.publish_at = null;
  addEvent(post, "unscheduled");
  writePost(dir, post);
  await putPostJson(s3Storage(s3, client), dir, post);
  console.log(`${dirName(post)}: approved, из очереди убран`);
  return true;
}

function printTable(head: string[], rows: string[][]): void {
  const width = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  for (const r of [head, ...rows]) console.log(r.map((c, i) => (i === r.length - 1 ? c : c.padEnd(width[i]))).join("  "));
}

async function cmdQueue(): Promise<boolean> {
  const root = postsRoot();
  const wanted = new Set(["approved", "queued"]);
  const local = new Map<string, Post>();
  for (const d of listPostDirs(root)) {
    const dir = join(root, d);
    if (!hasPost(dir)) continue;
    try {
      local.set(d, readPost(dir));
    } catch {
      continue;
    }
  }
  const remote = new Map((await listBucketPosts(bucketClient(loadS3()), bucketPrefix(), log)).map((e) => [e.dir, e.post]));
  const dirs = [...new Set([...local.keys(), ...remote.keys()])]
    .filter((d) => wanted.has(local.get(d)?.status ?? "") || wanted.has(remote.get(d)?.status ?? ""))
    .sort();
  const when = (p: Post | undefined) => (p?.publish_at ? formatLocal(p.publish_at) : "—");
  const rows = dirs.map((d) => {
    const l = local.get(d);
    const r = remote.get(d);
    return [d, l?.status ?? "нет папки", r?.status ?? "нет в бакете", when(l), when(r)];
  });
  if (!rows.length) {
    console.log("очередь пуста: постов approved и queued нет ни локально, ни в бакете");
    return true;
  }
  printTable(["пост", "локально", "в бакете", `время локально (${TZ})`, "время в бакете"], rows);
  return true;
}

async function cmdPull(): Promise<boolean> {
  const root = postsRoot();
  const entries = await listBucketPosts(bucketClient(loadS3()), bucketPrefix(), log);
  let pulled = 0;
  let missing = 0;
  for (const e of entries) {
    const dir = join(root, e.dir);
    if (!hasPost(dir)) {
      missing++;
      continue;
    }
    const localText = readFileSync(postPath(dir), "utf8");
    const localPost = readPost(dir);
    const f = fresher(e.post, e.text, localPost, localText);
    if (f === "bucket") {
      const tmp = `${postPath(dir)}.tmp-${process.pid}`;
      writeFileSync(tmp, e.text.endsWith("\n") ? e.text : `${e.text}\n`);
      renameSync(tmp, postPath(dir));
      pulled++;
      console.log(`  ${e.dir}: ${localPost.status} → ${e.post.status}${e.post.instagram?.permalink ? ` ${e.post.instagram.permalink}` : ""}`);
    } else if (f === "local") console.log(`  ${e.dir}: локальная копия новее бакета — не тронута`);
    else if (f === "diverged") console.log(`  предупреждение: ${e.dir}: копии расходятся при одном последнем событии — не тронута`);
  }
  console.log(`pull: обновлено ${pulled} из ${entries.length}${missing ? `; без локальной папки ${missing}` : ""}`);
  return true;
}

async function cmdTick(dryRun: boolean): Promise<boolean> {
  const s3 = loadS3();
  const client = bucketClient(s3);
  const ig = makeIg();
  let ok = true;
  if (needsRefresh(ig.cfg)) {
    const why = ig.cfg.tokenExpiresAt ? `осталось дней: ${daysLeft(ig.cfg.tokenExpiresAt)}` : "срок неизвестен";
    if (dryRun) console.log(`  токен: пора продлить (${why}); --dry-run не продлевает`);
    else
      try {
        console.log(`  токен продлён до ${await refreshAndSave(ig)} (было: ${why})`);
      } catch (e) {
        ok = false;
        console.log(`  токен не продлён: ${(e as Error).message}`);
      }
  }
  const r = await tick({
    client,
    prefix: bucketPrefix(),
    ig,
    storage: s3Storage(s3, client),
    log,
    out: (m) => console.log(m),
    now: () => new Date(),
    host: process.env.PHOTO_POST_HOST || hostname(),
    pid: process.pid,
    dryRun,
    sleep: realSleep,
  });
  return ok && r.ok;
}

async function main(): Promise<void> {
  const [cmd, ...rest] = process.argv.slice(2);
  const { values, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h", default: false },
      series: { type: "string" },
      "dry-run": { type: "boolean", default: false },
      check: { type: "boolean", default: false },
    },
  });
  if (!cmd || cmd === "--help" || cmd === "-h" || cmd === "help") {
    console.log(HELP[""]);
    return;
  }
  if (!(cmd in HELP)) fail(`неизвестная команда ${cmd}\n\n${HELP[""]}`, 2);
  if (values.help) {
    console.log(HELP[cmd]);
    return;
  }
  const ref = positionals[0];
  let ok = true;
  switch (cmd) {
    case "new":
      cmdNew(ref, values.series);
      break;
    case "check":
      ok = cmdCheck(needPost(ref, cmd));
      break;
    case "upload":
      ok = await cmdUpload(needPost(ref, cmd));
      break;
    case "preview":
      ok = cmdPreview(needPost(ref, cmd));
      break;
    case "approve":
      ok = await cmdApprove(needPost(ref, cmd));
      break;
    case "publish":
      ok = await cmdPublish(needPost(ref, cmd), values["dry-run"]);
      break;
    case "schedule":
      ok = await cmdSchedule(needPost(ref, cmd), positionals[1], positionals[2]);
      break;
    case "unschedule":
      ok = await cmdUnschedule(needPost(ref, cmd));
      break;
    case "queue":
      ok = await cmdQueue();
      break;
    case "tick":
      ok = await cmdTick(values["dry-run"]);
      break;
    case "pull":
      ok = await cmdPull();
      break;
    case "status":
      ok = cmdStatus(ref);
      break;
    case "refresh-token":
      ok = await cmdRefresh(values.check);
      break;
  }
  if (!ok) process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => fail((e as Error).message));
}

