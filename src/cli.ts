// zerno: prepare and publish photo posts to Instagram. A post is a folder
// <NNN>-<slug>/ under PHOTO_POST_ROOT (~/Pictures/export/instagram) with
// NN-<name>.jpg frames, caption.txt and post.json; its mirror in the bucket is
// photo/posts/<NNN>-<slug>/, read by Instagram through the public base.
//
// Secrets: ~/.config/photo-post/s3.env and ig.env (PHOTO_POST_CONFIG to
// override), never printed. The queue: schedule puts an approved post in the
// bucket as queued with publish_at, and `tick` publishes it from the bucket
// alone; pull brings its post.json back. Publishing today runs from the dotfiles
// timer photo-post-tick.timer on dirac, every ten minutes, at the time each post names.
// Threads come later: post.json keeps a `threads` key at null for it.

import { DatabaseSync } from "node:sqlite";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { checkCaption, checkPost, captionLength, hashtags, identify, mb } from "./checks.ts";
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
import { refusal } from "./readonly.ts";
import { PUBLISH_TIME, TZ, formatLocal, fresher, lockState, parseMarker, zonedToUtc } from "./schedule.ts";
import type { S3Client } from "./s3.ts";
import { bucketClient, contentType, objectKey, publicUrl, s3Storage, verifyUrls, type Storage } from "./storage.ts";
import { listBucketPosts, tick } from "./tick.ts";
import { backup, findAlbum, inAlbum, missingFolders, rowsByPath, twin, withKeyword } from "./import/catalog.ts";
import { destRoot, statePath } from "./import/config.ts";
import { readTags } from "./import/exif.ts";
import { importDay } from "./import/omaraw-import.ts";
import { runRawSync } from "./import/rawsync.ts";
import { runImport, type ImportState } from "./import/run.ts";
import { catalogPath, openOmaraw, preflight as omarawPreflight, stopLine } from "./omaraw.ts";
import { notify, told } from "./notify.ts";
import { openCatalog } from "./series/catalog.ts";
import { runSeries } from "./series/command.ts";
import { applyEdits, LOOKS_DIR, lookPaths, readStarts, startsPath, writeStarts } from "./site/apply.ts";
import { makeBases } from "./site/base.ts";
import { bangkokDay, putPage, removePage, cacheDir as siteCacheDir, checkRequest, findTools, listSelections as siteList, mirrorPath, pageUrl, pendingEdits, publishRender, allSeries, pull as sitePull, push as sitePush, pushPublished, putSeries, addPosts, replaceFrame, putTexts, readCatalog, readMirror, removeSelection as siteRemove, settlePost, siteConfig, sitePicks } from "./site/client.ts";
import { nn, problems } from "./site/compose.ts";
import type { ThreadPost } from "./site/threads.ts";
import { publishedHere, runQueue } from "./site/queue.ts";
import { albumOfFolders, albumOfSeries, card as openCard, homeOf, makeCopies, openDir, openStoryPath, writeJson, type Copy, type OpenAlbum, type OpenStory } from "./moments/open.ts";
import { photoKey, photoWordsPath, pinPlanPath, planPins, townOf, type PhotoWords, type PinPlan } from "./moments/pins.ts";
import { dayAt } from "./moments/server.ts";
import { buildAlbum, lockAlbum, momentsDir, pickedFor, readyPath, readPasswords, setPassword, storyPath, type Story } from "./moments/build.ts";
import type { SitePicks } from "./series/picks.ts";
import { takenDates } from "./series/taken.ts";
import { daysLeft, refreshAndSave, refreshBeforeTick } from "./token.ts";

export { daysLeft };

const HELP: Record<string, string> = {
  "": `zerno — photo posts to Instagram through the Graph API

  zerno new <slug> [--series <name>]     new folder NNN-<slug> and post.json (draft)
  zerno check <post>                     frames, caption, post.json against Instagram's limits
  zerno upload <post>                    frames, caption.txt, post.json to the bucket; urls in post.json
  zerno preview <post>                   what goes to Instagram + the contact sheet preview.jpg
  zerno approve <post>                   status approved — only after the photographer's word
  zerno publish <post> [--dry-run]       publish; --dry-run checks everything, creates no containers
  zerno schedule <post> <YYYY-MM-DD> [HH:MM]  to the queue: approved → queued for that time (Asia/Bangkok)
  zerno unschedule <post>                off the queue: queued → approved
  zerno queue                            the queue: approved and queued, locally and in the bucket
  zerno tick [--dry-run]                 publish one post from the bucket whose time has come (timer)
  zerno pull                             post.json from the bucket to the folders where the bucket copy is newer
  zerno status [<post>]                  table of posts or one post
  zerno refresh-token [--check]          refresh the token (--check: how many days are left)
  zerno import [<card>]                  copy the Fuji card into day folders and add the new frames to the OmaRAW catalog
  zerno series <prepare|build|keep|undo> [<run>]  post series from the frames picked in OmaRAW
  zerno site <push|pull|apply|series|add|replace|texts|queue|list|rm|deploy> [<file>|<slug>|<id>…]  the review site on fermi: selections out, decisions and edits back
  zerno open push                                 the photographer's own page: every open series whole
  zerno threads <draft|list|deploy> [<file>]       the queue of Threads and its publisher on dirac
  zerno moments <push|password|rm|deploy> [<album>] [<title>|<password>]  family albums on moments.x9b.dev, behind a password

<post> — a folder path, NNN or NNN-slug. Details: zerno <command> --help
Environment: PHOTO_POST_ROOT (post folders), PHOTO_POST_CONFIG (s3.env, ig.env), PHOTO_POST_PREFIX (posts),
PHOTO_POST_HOST (machine name in history), PHOTO_POST_MAX_WIDTH (only for a size trial: lift the width limit 1440)
Off: new, preview, publish and tick without --dry-run, refresh-token without --check refuse; publishing runs from the dotfiles timer photo-post-tick.timer on dirac.
upload, approve, schedule and unschedule write to the bucket: the agent runs them only after the photographer's word.`,
  new: `zerno new <slug> [--series <name>]

The number is the largest NNN in the posts folder + 1. If the folder NNN-<slug> already exists
without a post.json, post.json is written for it with its number (this is how posts assembled by hand are adopted).`,
  check: `zerno check <post>

Frames NN-<name>.jpg (1–10, JPEG, up to 8 MB, width 320–1440, aspect ratio 4:5 … 1.91:1),
caption (up to 2200 characters, up to 5 hashtags), the fields of post.json. Exit code 1 on an error.`,
  upload: `zerno upload <post>

For a draft it first updates frames from the folder. Puts the frames, caption.txt and post.json into
<S3_BUCKET>/<PHOTO_POST_PREFIX>/<NNN-slug>/, checks a HEAD of every frame at its public
URL (200 + image/jpeg), writes urls and puts post.json once more.`,
  preview: `zerno preview <post>

Number, status, frames with their public URLs and sizes, the caption as is, the number of characters
and hashtags. Builds preview.jpg in the post folder (montage); it does not go to the bucket.`,
  approve: `zerno approve <post>

draft → approved, an event in history, post.json to the bucket again. Needs a clean check and
uploaded urls. The agent runs it only after the photographer's word.`,
  publish: `zerno publish <post> [--dry-run]

Refuses if status is not approved, instagram.media_id is set, urls are missing or a URL does not answer,
check has errors, the quota is used up. --dry-run makes all these checks and creates no
containers. Otherwise: containers → FINISHED → media_publish → permalink; post.json
(status published, instagram, history) locally and in the bucket. On a failure the container ids and
the error stay in history, exit code 1.`,
  schedule: `zerno schedule <post> <YYYY-MM-DD> [HH:MM]

Only for approved. Date and time are in Asia/Bangkok, the time in steps of ten minutes, 16:20 when it is
left out: the dotfiles timer photo-post-tick.timer on dirac looks at the queue every ten minutes.
post.json gets publish_at — that time in UTC, status queued and
the event scheduled. The frames must
already be in the bucket (HEAD of every public URL: 200 + image/jpeg). caption.txt and post.json
go to the bucket. Refuses if the bucket copy of post.json is newer than the local one (pull).`,
  unschedule: `zerno unschedule <post>

queued → approved, publish_at null, the event unscheduled, post.json to the bucket. Refuses if in
the bucket the post is no longer queued (pull first) or tick is publishing it right now.`,
  queue: `zerno queue

Posts approved and queued: status and time (Asia/Bangkok) locally and in the bucket.`,
  tick: `zerno tick [--dry-run]

For a timer on a machine without the post folders: reads the bucket only. Takes the oldest queued
post whose publish_at has come (one a run, the earliest first, a failed one again after 15 minutes; one more than an hour late is taken off the queue as missed; none — exits 0 silently), sets the marker
<post>/.publishing (another run younger than 30 minutes — wait), publishes by the public URLs
of the frames and writes post.json back to the bucket after every step. A refused check — status approved and tick_refused in history;
three failures in a row — approved too. Before publishing it refreshes the token if
IG_TOKEN_EXPIRES_AT is less than 10 days away (or the expiry is unknown). --dry-run: checks only,
writes and creates nothing. Exit code 1 on a failure.`,
  pull: `zerno pull

For every post in the bucket that has a local folder: if the last history event of the bucket copy
is later than the local one, the local post.json is replaced with the bucket copy.`,
  status: `zerno status [<post>]

Without an argument — a table: number, slug, status, frames, permalink. With an argument — one post.`,
  "refresh-token": `zerno refresh-token [--check]

--check: how many days are left by IG_TOKEN_EXPIRES_AT in ig.env. Without the flag: exchanges
the token (it must be at least 24 hours old), ig.env is rewritten whole through
a temporary file (mode 600) with the new IG_TOKEN and IG_TOKEN_EXPIRES_AT.`,
  import: `zerno import [<card>]

Brings a Fuji card into the OmaRAW catalog, in this order:
  1. stops when the catalog is missing, omaraw does not start or OmaRAW is open;
  2. finds the day folders of the catalog moved inside the RAW root, by the names and sizes of their files;
  3. copies the new RAF files of the card into <RAW root>/<YYYY-MM-DD>/ with raw-sync;
  4. nothing moved and nothing new — one line, the catalog is not changed;
  5. backs the catalog up into backups/ beside it and prints the path;
  6. relinks the moved folders;
  7. removes a fresh copy of a frame the catalog already holds in a moved folder;
  8. adds the new frames to the catalog (with automatic tags); stops first, naming the files, when a day folder
     already holds an image the catalog does not have and the run did not copy — OmaRAW imports a whole folder;
  9. puts them into the album "Import <date> — Fuji card" and into <YYYY-MM-DD> under <YYYY-MM> under "По дням";
 10. adds the keyword import-<date>, and writes the start values of a known recipe on frames nobody edited;
 11. checks that the start values hold, and prints a summary: every other recipe is named, its frames are left as they are.
A run that stops after the copy keeps its files in the state file, and the next run finishes them.

<card> is the card's folder; without it raw-sync finds the card under /run/media/$USER.
Environment: ZERNO_CATALOG (the catalog, ~/.local/share/omaraw/catalog.db), RAW_SYNC_DEST (the RAW root,
~/Pictures/RAW), ZERNO_STATE (the folder of import-pending.json, $XDG_STATE_HOME/zerno or ~/.local/state/zerno).
OmaRAW must be closed. Places, flags, ratings and labels are not set.
Needs raw-sync, exiftool, sqlite3 and omaraw on PATH.`,
  site: `zerno site <push|pull|apply|series|add|replace|texts|queue|list|rm|deploy> [<file>|<slug>|<id>…]

The review site (ZERNO_SITE_URL, ZERNO_SITE_PAGE and ZERNO_SITE_TOKEN in ~/.config/zerno/site.env):
  push <file>  a selection: JSON {slug, title, note?, frames: [{id, note?, group?}]}; makes JPEG copies from the
               camera preview of each raw file (400 px and 1600 px, ~/.cache/zerno/site/), uploads the ones the
               site lacks, then the selection; the catalog's own flags and stars seed frames the site has not seen;
  pull         the photographer's decisions from the site into ~/.local/state/zerno/site-decisions.json;
  apply [<id>…] the photographer's edits from the site (turn, horizon, crop, exposure, contrast, saturation)
               carried into the RAF through OmaRAW (closed first), laid over the frame's start kept in
               ~/.local/state/zerno/site-starts.json, a snapshot before the first one; the render goes back to the site;
  series [<file>] a series for the photographer to compose: JSON {slug, title, idea, pool, posts: [{name, caption,
               place, tags, frames: [ids, in order]}]}, 10 frames a post; refused once the photographer has worked
               on that series. Without a file: every series, its posts, days and what keeps a post from approval;
  add <file>   new draft posts at the end of a series that is there, also one the photographer has worked on: JSON
               {slug, posts: [as in series]}; its other posts and their approvals stay;
  replace <series> <post> <frame> <new frame>
               another frame in the place of one, when the photographer asked for it; the day stays, the post waits
               for a new approval;
  texts <file> new texts for single posts, the frames and their order stay: JSON {slug, posts: [{n, name?, caption?,
               place?, tags?}]}; an approved post becomes a draft again;
  queue        the posts approved on the site go into the publishing queue on the day approved there (folder,
               check, upload, approve, schedule), the ones the photographer took off come back, and the site
               hears what was published;
  list         the selections on the site with their counts;
  rm <slug>    takes a selection off the site; the decisions and the copies stay;
  deploy       builds the page (pnpm site:build), copies src/site/{server,auth,store,edit,compose,threads}.ts and site/dist to
               /srv/zerno-site/app on fermi and restarts the
               container of the Dokploy stack zerno/site (deploy/site/compose.yml).
Only the copies of the frames named leave einstein, never a raw file.`,
  open: `zerno open push

Builds the photographer's own page (https://helios-m42.x9b.dev) from the series named in
~/.local/state/zerno/open.json and copies it to fermi: the picked frames of each series and those of
its posts, 1600 px, without EXIF. What is no longer named there leaves the page. Run it again after
\`site queue\` told the site that a post is out. The code goes out with \`zerno moments deploy\`.`,
  threads: `zerno threads draft <file>|list|deploy

The queue of Threads on the review site (Queue, tab Threads): up to 20 photos of the open page a post, at 13:00
and 16:20 in Asia/Bangkok. Approve on the site is the photographer's word; the agent never calls it.
  draft <file>  [{name, text, topic, photos: [{key: "<series>/<photo>", file, alt}]}], all in English: takes the place
                of the earlier drafts, what is approved or out stays
  list          every post with its state, its time, its link and its numbers
  deploy        copies src/threads/tick.ts and its timer to dirac; the keys there: ~/.config/photo-post/threads.env`,
  moments: `zerno moments <push|password|rm|deploy> [<album>] [<title>|<password>]

Family albums for the relatives, open to the internet at https://moments.x9b.dev/<album> behind a password:
  push <album> [<title>]  the picked frames of the selection of that name: full-size JPEG from OmaRAW (closed first),
               two smaller copies, two archives (~/.cache/zerno/moments/<album>), copied to fermi; only after the
               photographer's word. Run again after more edits, it exports only what changed; the renders
               \`zerno site apply\` left in full size are taken as they are. The words, the cover, the
               chapters and the scenes: ~/.local/state/zerno/moments/<album>.json (Story in src/moments/build.ts);
  password <album> [<password>]  sets the password (10 characters or more) and ends every visit made with the old
               one; without a password prints the one that is set (~/.config/zerno/moments.json, mode 600);
  rm <album>   takes the album off the internet; the files on einstein stay;
  deploy       builds the page (moments/, Svelte), copies it and the server (src/moments/server.ts) to fermi and restarts its container
               (Dokploy stack zerno/moments, deploy/moments/compose.yml).
Never a RAW file, never anything of the review site.`,
  series: `zerno series <prepare|build|keep|undo> [<run>] [--rating N]

Makes posts of 10 frames from the frames picked in OmaRAW, in capture order:
  prepare  lists the picks, splits them into posts, exports a preview of each frame and writes decisions.json;
           --rating N takes the frames with at least N stars instead of the picks;
  build    writes the agent's horizon and 4:5 crop from decisions.json, grain and sharpening into the catalog
           after a snapshot of each frame, exports the final 1440x1800 frames and a contact sheet per post;
  keep     after the photographer's yes: local draft folders NNN-<slug>-NN with the frames, caption.txt and
           post.json, and series-<first>-<last>.json with one publishing date per post; it uploads, approves
           and schedules nothing;
  undo     after a no: every frame the build changed goes back to its history position before the build.
<run> is a folder under <post root>/_series/; without it the latest run is taken.
A field the photographer set — crop, levelling, grain, sharpening — is left as it was.
Environment: ZERNO_CATALOG (the catalog, ~/.local/share/omaraw/catalog.db), PHOTO_POST_ROOT (post folders and runs).
OmaRAW must be closed. Flags, ratings and labels are never set.
Needs omaraw, magick and montage on PATH.`,
};

const log = (msg: string) => console.error(`  · ${msg}`);

function fail(msg: string, code = 1): never {
  console.error(`zerno: ${msg}`);
  process.exit(code);
}

function needPost(ref: string | undefined, cmd: string): string {
  if (!ref) fail(`<post> is required\n\n${HELP[cmd]}`, 2);
  return resolvePost(postsRoot(), ref);
}

function printReport(r: { errors: string[]; warnings: string[] }): void {
  for (const w of r.warnings) console.log(`  warning: ${w}`);
  for (const e of r.errors) console.log(`  ERROR: ${e}`);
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
  if (!slug) fail(`<slug> is required\n\n${HELP.new}`, 2);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) fail(`slug "${slug}": only a-z, 0-9 and hyphens`, 2);
  const root = postsRoot();
  const existing = listPostDirs(root).find((d) => d.slice(4) === slug);
  let dir: string;
  let number: string;
  if (existing) {
    dir = join(root, existing);
    if (hasPost(dir)) fail(`${dir}/post.json already exists`);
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
  console.log(`${dir}/post.json: ${number}-${slug}, draft, frames ${post.frames.length}`);
}

function cmdCheck(dir: string): boolean {
  const post = readPost(dir);
  const r = runCheck(dir, post);
  console.log(`${dirName(post)}: ${post.status}, frames ${r.frames.length}`);
  for (const f of r.frames) console.log(`  ${f.name}  ${f.width}x${f.height}  ${f.colorspace}  ${mb(f.bytes)}`);
  if (r.caption !== null) console.log(`  caption: ${captionLength(r.caption)}/2200 characters, hashtags ${hashtags(r.caption).length}/5`);
  printReport(r);
  console.log(r.errors.length ? `errors: ${r.errors.length}` : "check: ok");
  return r.errors.length === 0;
}

async function putPostJson(storage: Storage, dir: string, post: Post): Promise<void> {
  await storage.put(join(dir, "post.json"), objectKey(bucketPrefix(), dirName(post), "post.json"), contentType("post.json"));
}

async function cmdUpload(dir: string): Promise<boolean> {
  const post = readPost(dir);
  if (post.status !== "draft") fail(`status ${post.status}: upload is for draft only — frames do not change after approval`);
  post.frames = folderFrames(dir).frames;
  const r = runCheck(dir, post);
  if (r.errors.length) {
    printReport(r);
    fail("check has errors, upload not started");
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
    for (const p of problems) console.log(`  ERROR: ${p}`);
    fail("public URLs do not answer, urls not written");
  }
  post.urls = urls;
  addEvent(post, "uploaded", { bucket: s3.bucket, prefix: `${prefix}/${dirName(post)}`, frames: post.frames.length });
  writePost(dir, post);
  await putPostJson(storage, dir, post);
  console.log(`  ${s3.bucket}/${objectKey(prefix, dirName(post), "post.json")}`);
  console.log(`upload: ok, ${urls.length} frames answer 200 image/jpeg`);
  return true;
}

function cmdPreview(dir: string): boolean {
  const post = readPost(dir);
  const caption = readCaption(dir, post);
  const { frames } = folderFrames(dir);
  console.log(`post ${post.number} — ${post.slug}${post.series ? ` (${post.series})` : ""}`);
  console.log(`status: ${post.status}`);
  console.log(`frames (${frames.length}):`);
  frames.forEach((f, i) => {
    const url = post.urls?.[post.frames.indexOf(f)] ?? "not uploaded";
    console.log(`  ${String(i + 1).padStart(2)}. ${f}  ${mb(statSync(join(dir, f)).size)}  ${url}`);
    const alt = post.alt_text?.[f];
    if (alt) console.log(`      alt: ${alt}`);
  });
  console.log("caption:\n-----");
  console.log(caption);
  console.log("-----");
  console.log(`characters ${captionLength(caption)}/2200, hashtags ${hashtags(caption).length}/5`);
  const sheet = join(dir, "preview.jpg");
  const cols = String(Math.min(frames.length, 5));
  execFileSync(
    "montage",
    [...frames.map((f) => join(dir, f)), "-tile", `${cols}x`, "-geometry", "360x360+6+6", "-background", "#1a1a1a", "-quality", "85", sheet],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
  console.log(`contact sheet: ${sheet}`);
  return true;
}

async function cmdApprove(dir: string): Promise<boolean> {
  const post = readPost(dir);
  if (post.status !== "draft") fail(`status ${post.status}, approve only from draft`);
  const r = runCheck(dir, post);
  if (r.errors.length || r.warnings.some((w) => w.startsWith("frames"))) {
    printReport(r);
    fail("check is not clean, approve not done");
  }
  if (!post.urls) fail("no urls: upload first, so that what is approved is what lies in the bucket");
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
  if (pf.quota) console.log(`  quota: ${pf.quota.usage}/${pf.quota.total ?? "?"} per 24 hours`);
  if (!pf.ok) {
    for (const p of pf.problems) console.log(`  REFUSED: ${p}`);
    console.log(dryRun ? "publish --dry-run: publishing refused" : "publish: not started");
    return false;
  }
  const kind = post.frames.length === 1 ? "single frame" : `carousel of ${post.frames.length}`;
  if (dryRun) {
    console.log(`  ${post.urls!.length} URLs answer 200 image/jpeg`);
    console.log(`publish --dry-run: ok — ${dirName(post)}, ${kind}; no containers created`);
    return true;
  }
  const caption = readCaption(dir, post);
  let ok = true;
  try {
    await publish(post, caption, deps);
    console.log(`published: ${post.instagram?.media_id} ${post.instagram?.permalink ?? "(permalink not received)"}`);
  } catch (e) {
    ok = false;
    console.log(`  ERROR: ${(e as Error).message}`);
    console.log("publish: failed, the container ids and the error are in history");
  }
  try {
    await putPostJson(storage, dir, post);
  } catch (e) {
    ok = false;
    console.log(`  post.json did not reach the bucket: ${(e as Error).message}`);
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
    if (!hasPost(dir)) return [d.slice(0, 3), d.slice(4), "—", String(folderFrames(dir).frames.length), "no post.json"];
    try {
      const p = readPost(dir);
      return [p.number, p.slug, p.status, String(p.frames.length), p.instagram?.permalink ?? ""];
    } catch (e) {
      return [d.slice(0, 3), d.slice(4), "?", "", (e as Error).message];
    }
  });
  const head = ["number", "slug", "status", "frames", "permalink"];
  const width = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  for (const r of [head, ...rows]) console.log(r.map((c, i) => (i === r.length - 1 ? c : c.padEnd(width[i]))).join("  "));
  return true;
}

async function cmdRefresh(check: boolean): Promise<boolean> {
  const cfg = loadIg();
  if (check) {
    if (!cfg.tokenExpiresAt) {
      console.log("token expiry unknown: no IG_TOKEN_EXPIRES_AT in ig.env (it appears after the first refresh-token)");
      return true;
    }
    if (Number.isNaN(Date.parse(cfg.tokenExpiresAt))) fail("IG_TOKEN_EXPIRES_AT in ig.env is not a date");
    const left = daysLeft(cfg.tokenExpiresAt);
    console.log(`token valid until ${cfg.tokenExpiresAt}, days left: ${left}`);
    return left > 0;
  }
  const expiresAt = await refreshAndSave({ cfg, api: fetchApi, sleep: realSleep, log });
  console.log(`token refreshed until ${expiresAt}; ${cfg.file} rewritten`);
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
    fail(`the bucket copy of post.json ${f === "bucket" ? "is newer than the local one" : "diverges from the local one"} (status in the bucket ${remote.post.status}): zerno pull first`);
}

async function cmdSchedule(dir: string, date: string | undefined, time = PUBLISH_TIME, extra?: string): Promise<boolean> {
  if (!date) fail(`a date is required\n\n${HELP.schedule}`, 2);
  if (extra) fail(`extra argument "${extra}"\n\n${HELP.schedule}`, 2);
  if (!/^([01]\d|2[0-3]):[0-5]0$/.test(time)) fail(`time "${time}": HH:MM in steps of ten minutes, ${TZ}`, 2);
  const publishAt = zonedToUtc(date, time);
  const post = readPost(dir);
  if (post.status !== "approved") fail(`status ${post.status}, schedule only for approved`);
  if (!post.urls || post.urls.length !== post.frames.length) fail("no urls, or their number differs from the number of frames: upload first");
  const cr = checkCaption(readCaption(dir, post));
  if (cr.errors.length) {
    printReport(cr);
    fail("caption has errors, not queued");
  }
  const s3 = loadS3();
  const client = bucketClient(s3);
  const storage = s3Storage(s3, client);
  refuseIfBucketNewer(dir, post, await bucketCopy(client, post));
  const problems = await verifyUrls(storage, post.urls);
  if (problems.length) {
    for (const p of problems) console.log(`  ERROR: ${p}`);
    fail("frames in the bucket do not answer at their public URLs, not queued");
  }
  if (Date.parse(publishAt) <= Date.now()) console.log(`  warning: ${date} ${time} has passed — the post goes out on the next tick of the timer on dirac`);
  post.status = "queued";
  post.publish_at = publishAt;
  addEvent(post, "scheduled", { publish_at: publishAt, local: `${date} ${time} ${TZ}` });
  writePost(dir, post);
  await storage.put(join(dir, post.caption_file), objectKey(bucketPrefix(), dirName(post), post.caption_file), contentType(post.caption_file));
  await putPostJson(storage, dir, post);
  console.log(`${dirName(post)}: queued for ${formatLocal(publishAt)} ${TZ} (${publishAt}); caption.txt and post.json in the bucket`);
  return true;
}

async function cmdUnschedule(dir: string): Promise<boolean> {
  const post = readPost(dir);
  if (post.status !== "queued") fail(`status ${post.status}, unschedule only for queued`);
  const s3 = loadS3();
  const client = bucketClient(s3);
  const remote = await bucketCopy(client, post);
  if (remote && remote.post.status !== "queued") fail(`status in the bucket ${remote.post.status}: zerno pull first`);
  refuseIfBucketNewer(dir, post, remote);
  const marker = parseMarker((await client.get(objectKey(bucketPrefix(), dirName(post), ".publishing")))?.toString("utf8") ?? null);
  const lock = lockState(marker, new Date());
  if (lock === "held") fail(`tick is publishing the post (${marker!.host}, since ${marker!.at}): wait and pull`);
  if (lock === "stale") console.log(`  warning: stale .publishing marker from ${marker!.host} — the last tick crashed`);
  post.status = "approved";
  post.publish_at = null;
  addEvent(post, "unscheduled");
  writePost(dir, post);
  await putPostJson(s3Storage(s3, client), dir, post);
  console.log(`${dirName(post)}: approved, taken off the queue`);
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
    return [d, l?.status ?? "no folder", r?.status ?? "not in bucket", when(l), when(r)];
  });
  if (!rows.length) {
    console.log("queue is empty: no approved or queued posts locally or in the bucket");
    return true;
  }
  printTable(["post", "local", "bucket", `time local (${TZ})`, "time in bucket"], rows);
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
    } else if (f === "local") console.log(`  ${e.dir}: the local copy is newer than the bucket — left alone`);
    else if (f === "diverged") console.log(`  warning: ${e.dir}: the copies diverge with the same last event — left alone`);
  }
  console.log(`pull: updated ${pulled} of ${entries.length}${missing ? `; without a local folder ${missing}` : ""}`);
  return true;
}

async function cmdTick(dryRun: boolean): Promise<boolean> {
  const s3 = loadS3();
  const client = bucketClient(s3);
  const ig = makeIg();
  const ok = await refreshBeforeTick(ig, dryRun, (m) => console.log(m));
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

// What a folder import of OmaRAW catalogues, subfolders included
// (/usr/share/doc/omaraw/USER-GUIDE.md, Importing): RAW files and the usual image formats.
const CATALOGUED = /\.(arw|raf|cr2|cr3|nef|nrw|orf|rw2|pef|srw|sr2|3fr|fff|iiq|rwl|x3f|gpr|dng|jpe?g|tiff?|png|webp|heic|heif|avif|jxl)$/i;

function listDirs(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const p = join(dir, e.name);
      out.push(p);
      walk(p);
    }
  };
  if (existsSync(root)) walk(root);
  return out;
}

async function cmdImport(card: string | undefined): Promise<boolean> {
  const catalog = catalogPath();
  return runImport({
    catalog,
    destRoot: destRoot(),
    statePath: statePath(),
    card,
    now: () => new Date(),
    out: (m) => console.log(m),
    rawSync: runRawSync,
    readTags,
    omaraw: openOmaraw(catalog),
    importDay,
    rowsByPath,
    twin,
    missingFolders,
    findAlbum,
    inAlbum,
    withKeyword,
    backup,
    exists: existsSync,
    isDir: (p) => existsSync(p) && statSync(p).isDirectory(),
    listDirs,
    size: (p) => statSync(p).size,
    listFiles: (dir) =>
      readdirSync(dir, { withFileTypes: true, recursive: true })
        .filter((e) => e.isFile() && !e.name.startsWith(".") && CATALOGUED.test(e.name))
        .map((e) => join(e.parentPath, e.name)),
    unlink: unlinkSync,
    rmdir: (p) => {
      if (readdirSync(p).length === 0) rmdirSync(p);
    },
    readState: (p) => JSON.parse(readFileSync(p, "utf8")) as ImportState,
    writeState: (p, state) => {
      mkdirSync(dirname(p), { recursive: true });
      const tmp = `${p}.tmp-${process.pid}`;
      writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`);
      renameSync(tmp, p);
    },
  });
}

async function cmdSite(sub: string | undefined, arg: string | undefined, rest: string[] = []): Promise<boolean> {
  const cfg = siteConfig();
  switch (sub) {
    case "push": {
      if (!arg) fail(`<file> is required\n\n${HELP.site}`, 2);
      // the base copies come from OmaRAW (src/site/base.ts): one OmaRAW process at a time
      const o = openOmaraw();
      omarawPreflight(o);
      const tools = findTools();
      const starts = readStarts(startsPath(dirname(mirrorPath())));
      await sitePush(checkRequest(JSON.parse(readFileSync(arg!, "utf8"))), cfg, {
        bases: (frames) => makeBases(frames, { catalog: o.catalog, dir: siteCacheDir(), starts, exiftool: tools.exiftool, magick: tools.magick, out: (l) => console.log(l) }),
      });
      return true;
    }
    case "pull": {
      const m = await sitePull(cfg);
      const picked = m.decisions.filter((d) => d.flag === 1).length;
      const rejected = m.decisions.filter((d) => d.flag === -1).length;
      const starred = m.decisions.filter((d) => d.stars > 0).length;
      console.log(`decisions from the site: ${m.decisions.length} frames — ${picked} picked, ${rejected} rejected, ${starred} with stars`);
      return true;
    }
    case "list": {
      const sels = await siteList(cfg);
      if (!sels.length) console.log("no selections on the site");
      for (const s of sels) console.log(`${s.slug.padEnd(28)} ${String(s.frames).padStart(4)} frames  ${String(s.picked).padStart(3)} picked  ${String(s.rejected).padStart(3)} rejected  ${(s.page ? `page of ${s.page.date}` : s.posts ? `posts ${s.posts.published} out, ${s.posts.queued} queued, ${s.posts.approved} approved, ${s.posts.draft} draft` : s.done ? "FINISHED: ready for posts" : `${s.frames - s.picked - s.rejected} unmarked`).padEnd(44)}  ${s.title}`);
      return true;
    }
    case "rm": {
      if (!arg) fail(`<slug> is required\n\n${HELP.site}`, 2);
      await siteRemove(cfg, arg!);
      console.log(`selection ${arg} is off the site`);
      return true;
    }
    case "apply": {
      // the photographer's edits from the site carried into the RAF, one OmaRAW process at a time
      const o = openOmaraw();
      omarawPreflight(o);
      const catalog = openCatalog(o);
      const dir = siteCacheDir();
      const tools = findTools();
      const sp = startsPath(dirname(mirrorPath()));
      const starts = readStarts(sp);
      const only = [arg, ...rest].filter(Boolean).map(Number);
      // the picks of a family album are rendered once, in full size, and `moments push` takes that render
      const albums = new Map<number, string>();
      for (const slug of Object.keys(readPasswords())) {
        const a = await fetch(`${cfg.url}/api/selections/${slug}`, { headers: { authorization: `Bearer ${cfg.token}` } });
        if (a.ok) for (const f of ((await a.json()) as { frames: { id: number; flag: number }[] }).frames) if (f.flag === 1) albums.set(f.id, slug);
      }
      const fresh = (id: number) => readyPath(albums.get(id)!, id, "new");
      let left = 0;
      await told("Developing the edits", () => applyEdits(
        {
          pending: () => pendingEdits(cfg),
          inspect: (id) => catalog.inspect(id),
          apply: (id, ops) => {
            const a = o.apply({ photo: id, ops });
            return { ok: a.ok !== false, results: Array.isArray(a.results) ? a.results : [] };
          },
          snapshot: (id, name) => void catalog.apply(id, [{ op: "catalog.saveSnapshot", args: [id, name] }]),
          publish: async (row, exported) => {
            const rv = await publishRender(cfg, row, exported, dir, tools);
            if (albums.has(row.id)) renameSync(fresh(row.id), readyPath(albums.get(row.id)!, row.id, editRevs([row.id]).get(row.id)!.rev));
            return rv;
          },
          full: (id) => {
            if (!albums.has(id)) return undefined;
            mkdirSync(dirname(fresh(id)), { recursive: true });
            return fresh(id);
          },
          shrink: (from, to, edge) => void execFileSync(tools.magick, [from, "-resize", `${edge}x${edge}>`, "-quality", "92", to]),
          starts,
          saveStarts: () => writeStarts(sp, starts),
          looks: lookPaths(LOOKS_DIR),
          dir,
          now: () => new Date(),
          out: (l) => {
            if (l.endsWith("left waiting")) left++;
            console.log(l);
          },
        },
        only.length ? only : undefined,
      ), (done, minutes) =>
        // a few frames are over before anyone has put the phone away
        minutes < 3 && !left ? null : { title: `${done} ${done === 1 ? "edit is" : "edits are"} developed`, text: left ? `${left} could not be carried over and still wait.` : "Every frame went through.", button: "Open grain", url: pageUrl(cfg) });
      return true;
    }
    case "series": {
      if (arg) {
        const s = await putSeries(cfg, JSON.parse(readFileSync(arg, "utf8")));
        console.log(`series ${s.slug}: ${s.posts.length} posts, ${s.posts.reduce((k, p) => k + p.frames.length, 0)} frames\n  ${pageUrl(cfg, `/albums/${s.slug}`)}`);
        return true;
      }
      const { series } = await allSeries(cfg);
      if (!series.length) console.log("no series on the site");
      for (const s of series) {
        console.log(`${s.slug}  ${s.title}`);
        for (const p of s.posts) {
          const bad = p.state === "draft" ? problems(s.title, p) : [];
          console.log(`  ${nn(p.n)}  ${p.state.padEnd(9)} ${p.state === "draft" && !p.date ? `(${p.plan})` : ` ${p.plan} `} ${p.time}  ${p.name}${p.off ? "  — to take off the queue" : ""}${bad.length ? `  — ${bad.join("; ")}` : ""}`);
        }
      }
      return true;
    }
    case "add": {
      if (!arg) fail(`<file> is required\n\n${HELP.site}`, 2);
      const t = JSON.parse(readFileSync(arg!, "utf8"));
      const s = await addPosts(cfg, t.slug, t.posts);
      console.log(`series ${s.slug}: ${t.posts.length} added, ${s.posts.length} posts now\n  ${pageUrl(cfg, `/albums/${s.slug}`)}`);
      return true;
    }
    case "replace": {
      const [n, from, to] = rest.map(Number);
      if (!arg || ![n, from, to].every(Number.isInteger)) fail(`<series> <post> <frame> <new frame> are required\n\n${HELP.site}`, 2);
      const p = (await replaceFrame(cfg, arg!, n, from, to)).posts[n - 1];
      console.log(`${arg} ${nn(n)}: ${from} → ${to}, ${p.state}, ${p.date ?? "no day"} ${p.time}\n  ${p.frames.map((f) => f.id).join(" ")}`);
      return true;
    }
    case "texts": {
      if (!arg) fail(`<file> is required\n\n${HELP.site}`, 2);
      const t = JSON.parse(readFileSync(arg!, "utf8"));
      for (const { n, ...texts } of t.posts) {
        await putTexts(cfg, t.slug, n, texts);
        console.log(`  ${t.slug} ${nn(n)}: ${Object.keys(texts).join(", ")}`);
      }
      return true;
    }
    case "queue": {
      const root = postsRoot();
      const cache = siteCacheDir();
      const exec = (cmd: string, args: string[]) => void execFileSync(cmd, args, { stdio: ["ignore", "ignore", "inherit"] });
      const ok = await runQueue({
        root,
        cache,
        exec,
        series: async () => (await allSeries(cfg)).series,
        settle: (slug, n, to) => settlePost(cfg, slug, n, to),
        bucket: () => listBucketPosts(bucketClient(loadS3()), bucketPrefix(), log),
        render: (id, out) => {
          const o = openOmaraw();
          omarawPreflight(o);
          if (existsSync(out)) unlinkSync(out);
          const a = o.apply({ photo: id, ops: [{ op: "engine.exportJpeg", args: [out, 2400, 92] }] });
          if (!existsSync(out) || (Array.isArray(a.results) && a.results.some((r: any) => r?.ok === false))) throw new Error(`frame ${id}: OmaRAW made no render`);
        },
        upload: cmdUpload,
        approve: cmdApprove,
        schedule: (dir, date, time) => cmdSchedule(dir, date, time),
        unschedule: cmdUnschedule,
        pull: cmdPull,
        out: (l) => console.log(l),
      });
      const { list, covers } = publishedHere(root, cache, exec);
      await pushPublished(cfg, list, covers);
      // the open page shows what is out by now
      if (existsSync(openStoryPath())) await cmdOpen("push");
      return ok;
    }
    case "deploy": {
      // the server is six files and node itself: copy them to fermi and restart the container
      const host = process.env.ZERNO_SITE_SSH || "mrbzzz@100.96.179.125";
      const port = process.env.ZERNO_SITE_SSH_PORT || "49222";
      const here = dirname(fileURLToPath(import.meta.url));
      execFileSync("pnpm", ["site:build"], { stdio: ["ignore", "ignore", "inherit"], cwd: join(here, "..") });
      const files = ["server.ts", "auth.ts", "store.ts", "edit.ts", "compose.ts", "threads.ts"].map((f) => join(here, "site", f));
      execFileSync("rsync", ["-a", "-e", `ssh -p ${port}`, ...files, `${host}:/srv/zerno-site/app/`], { stdio: "inherit" });
      execFileSync("rsync", ["-a", "--delete", "-e", `ssh -p ${port}`, join(here, "../site/dist/"), `${host}:/srv/zerno-site/app/dist/`], { stdio: "inherit" });
      execFileSync("ssh", ["-p", port, host, "docker restart $(docker ps -q --filter name=zerno-site) >/dev/null"], { stdio: "inherit" });
      for (let i = 0; i < 60; i++) {
        try {
          const r = await fetch(`${cfg.url}/healthz`);
          if (r.ok) {
            console.log(`site deployed: ${pageUrl(cfg)}`);
            return true;
          }
        } catch {}
        await new Promise((r) => setTimeout(r, 1000));
      }
      fail(`the site does not answer ${cfg.url}/healthz after the restart`);
    }
    default:
      fail(`zerno site push|pull|apply|series|add|replace|texts|queue|list|rm|deploy\n\n${HELP.site}`, 2);
  }
  return false;
}

/** edit_rev and path of frames in the catalog, read-only. */
function editRevs(ids: number[]): Map<number, { rev: number; path: string }> {
  const db = new DatabaseSync(`file:${catalogPath()}?immutable=1`, { readOnly: true });
  try {
    const q = db.prepare("SELECT edit_rev AS rev, path FROM assets WHERE id = ?");
    return new Map(ids.map((id) => [id, q.get(id) as { rev: number; path: string }]));
  } finally {
    db.close();
  }
}

async function cmdMoments(sub: string | undefined, slug: string | undefined, arg: string | undefined): Promise<boolean> {
  const URL_ = "https://moments.x9b.dev";
  const host = process.env.ZERNO_SITE_SSH || "mrbzzz@100.96.179.125";
  const port = process.env.ZERNO_SITE_SSH_PORT || "49222";
  const home = "/srv/zerno-moments";
  const ssh = (cmd: string, input?: string) => execFileSync("ssh", ["-p", port, host, cmd], { input, stdio: [input === undefined ? "ignore" : "pipe", "inherit", "inherit"] });
  const rsync = (...args: string[]) => execFileSync("rsync", ["-a", "-e", `ssh -p ${port}`, ...args], { stdio: "inherit" });
  if (sub !== "deploy" && (!slug || !/^[a-z0-9][a-z0-9-]{0,40}$/.test(slug))) fail(`<album> is required: a-z, 0-9 and hyphens\n\n${HELP.moments}`, 2);
  switch (sub) {
    case "push": {
      if (!readPasswords()[slug!]) fail(`set the password first: zerno moments password ${slug} <password>`);
      const cfg = siteConfig();
      const r = await fetch(`${cfg.url}/api/selections/${slug}`, { headers: { authorization: `Bearer ${cfg.token}` } });
      if (!r.ok) fail(`no selection ${slug} on the review site`);
      const sel = (await r.json()) as { summary: { title: string }; frames: import("./site/store.ts").FrameOut[] };
      const frames = pickedFor(sel.frames);
      const story: Story = existsSync(storyPath(slug!)) ? JSON.parse(readFileSync(storyPath(slug!), "utf8")) : {};
      process.on("exit", lockAlbum(slug!));
      const { dir, album } = await told(`The album ${slug}`, () => buildAlbum(slug!, arg || story.title || sel.summary.title, frames, {
        omaraw: () => {
          const o = openOmaraw();
          omarawPreflight(o);
          return o;
        },
        catalog: editRevs,
        exiftool: findTools().exiftool,
        out: (l) => console.log(l),
      }, story), () => null);
      ssh(`mkdir -p ${home}/data/${slug}`);
      // the photos first, the list that names them after, what is no longer picked last
      const files = ["full", "m", "s", "full.zip", "screen.zip"].map((f) => join(dir, f));
      rsync(...files, `${host}:${home}/data/${slug}/`);
      if (album.card) rsync(join(dir, "card.jpg"), `${host}:${home}/data/${slug}/`);
      rsync(join(dir, "album.json"), `${host}:${home}/data/${slug}/`);
      rsync("--delete", ...["full", "m", "s"].map((f) => join(dir, f)), `${host}:${home}/data/${slug}/`);
      console.log(`album ${slug}: ${frames.length} photos, full ${((album.zips.full ?? 0) / 1e9).toFixed(2)} GB, for a phone ${((album.zips.screen ?? 0) / 1e6).toFixed(0)} MB`);
      console.log(`  ${URL_}/${slug}`);
      await putPage(cfg, slug!, { title: album.title, url: `${URL_}/${slug}`, locked: true, date: bangkokDay(), photos: frames.length });
      notify({ title: `The album is ready: ${album.title}`, text: `${frames.length} photos behind the password, with the archives.`, button: "Open the album", url: `${URL_}/${slug}` });
      return true;
    }
    case "password": {
      if (!arg) {
        const p = readPasswords()[slug!];
        if (!p) fail(`${slug} has no password yet`);
        console.log(p);
        return true;
      }
      const auth = await setPassword(slug!, arg);
      ssh(`umask 077 && mkdir -p ${home}/data/${slug} && chmod 755 ${home}/data/${slug} && cat > ${home}/data/${slug}/auth.json.tmp && mv ${home}/data/${slug}/auth.json.tmp ${home}/data/${slug}/auth.json`, JSON.stringify(auth));
      console.log(`${slug}: the password is set`);
      return true;
    }
    case "rm": {
      ssh(`rm -rf ${home}/data/${slug}`);
      await removePage(siteConfig(), slug!).catch((e) => console.error(`the review site still calls it published: ${(e as Error).message}`));
      console.log(`album ${slug} is off ${URL_}; its files stay in ${momentsDir(slug!)}`);
      return true;
    }
    case "deploy": {
      const here = dirname(fileURLToPath(import.meta.url));
      execFileSync("pnpm", ["moments:build"], { cwd: join(here, ".."), stdio: "inherit" });
      ssh(`mkdir -p ${home}/app/page ${home}/data`);
      rsync(join(here, "moments/server.ts"), `${host}:${home}/app/`);
      rsync("--delete", `${join(here, "../moments/dist")}/`, `${host}:${home}/app/page/`);
      ssh(`c=$(docker ps -aq --filter name=zerno-moments); [ -z "$c" ] || docker restart $c >/dev/null`);
      console.log("moments: code copied to fermi");
      return true;
    }
    default:
      fail(`zerno moments push|password|rm|deploy\n\n${HELP.moments}`, 2);
  }
}

const OPEN_ORIGIN = "https://helios-m42.x9b.dev";
/** The photographer's own page: every open series whole, `src/moments/open.ts`. */
/** The queue of Threads: the agent's drafts go in, the publisher on dirac is put in place. */
async function cmdThreads(sub: string | undefined, file: string | undefined): Promise<boolean> {
  const cfg = siteConfig(), head = { authorization: `Bearer ${cfg.token}`, "content-type": "application/json" };
  const ask = async (method: string, body?: unknown) => {
    const r = await fetch(`${cfg.url}/api/agent/threads`, { method, headers: head, body: body === undefined ? undefined : JSON.stringify(body) });
    const b = (await r.json()) as { posts: ThreadPost[]; error?: string };
    if (!r.ok) fail(`the review site: ${b.error ?? r.status}`);
    return b.posts;
  };
  const show = (l: ThreadPost[]) => l.forEach((p) => console.log(`${nn(p.n)}  ${p.state.padEnd(10)} ${p.slot ?? p.plan ?? ""}  ${String(p.photos.length).padStart(2)} photos  ${p.name}${p.stats ? `  ${p.stats.views} views, ${p.stats.likes} likes` : ""}${p.permalink ? `  ${p.permalink}` : ""}${p.error ? `  (${p.error})` : ""}`));
  if (sub === "draft" && file) show(await ask("PUT", JSON.parse(readFileSync(file, "utf8"))));
  else if (sub === "list") show(await ask("GET"));
  else if (sub === "deploy") {
    const host = process.env.GRAIN_BOT_SSH || "mrbzzz@100.92.178.47", port = process.env.GRAIN_BOT_SSH_PORT || "49222", here = dirname(fileURLToPath(import.meta.url));
    const ssh = (cmd: string) => execFileSync("ssh", ["-p", port, host, cmd], { stdio: ["ignore", "inherit", "inherit"] });
    ssh("mkdir -p ~/.local/share/zerno-threads");
    execFileSync("scp", ["-q", "-P", port, join(here, "threads/tick.ts"), `${host}:.local/share/zerno-threads/tick.ts`], { stdio: "inherit" });
    execFileSync("scp", ["-q", "-P", port, ...["service", "timer"].map((x) => join(here, `../deploy/threads/threads-tick.${x}`)), `${host}:.config/systemd/user/`], { stdio: "inherit" });
    ssh("~/.local/share/mise/shims/node --experimental-strip-types --no-warnings ~/.local/share/zerno-threads/tick.ts --check && systemctl --user daemon-reload && systemctl --user enable -q --now threads-tick.timer && systemctl --user list-timers --no-pager threads-tick.timer | head -2");
  } else fail(`zerno threads draft <file>|list|deploy\n\n${HELP.threads}`, 2);
  return true;
}

async function cmdOpen(sub: string | undefined): Promise<boolean> {
  if (sub !== "push") fail(`zerno open push\n\n${HELP.open}`, 2);
  if (!existsSync(openStoryPath())) fail(`nothing is open: ${openStoryPath()} is not there`);
  const story: OpenStory = JSON.parse(readFileSync(openStoryPath(), "utf8"));
  const cfg = siteConfig(), tools = findTools(), dir = openDir(), root = postsRoot();
  mkdirSync(dir, { recursive: true });
  const head = { authorization: `Bearer ${cfg.token}` };
  const get = async (path: string) => {
    const r = await fetch(cfg.url + path, { headers: head });
    if (!r.ok) fail(`the review site: ${path} answers ${r.status}`);
    return r;
  };
  const all = ((await (await get("/api/series")).json()) as { series: import("./site/compose.ts").Series[] }).series;
  const size = (file: string) => { const [w, h] = execFileSync(tools.magick, ["identify", "-format", "%w %h", file], { encoding: "utf8" }).split(" ").map(Number); return { w, h }; };
  const albums = new Map<string, OpenAlbum>(), copies: Copy[] = [], out: { slug: string; n: number; date: string }[] = [];
  for (const o of story.series) {
    if (o.folders) {
      const ids = readdirSync(root).filter((d) => d.includes(`-${o.folders}-`)).flatMap((d) => readdirSync(join(root, d))).map((f) => Number(f.match(/^\d\d-(\d+)\.jpg$/)?.[1])).filter(Boolean);
      const taken = readCatalog(ids);
      const a = albumOfFolders(root, o.folders, o, (id) => taken.get(id)?.captured, size);
      albums.set(o.slug, a.album);
      copies.push(...a.copies);
      a.album.chapters.forEach((c, i) => out.push({ slug: o.slug, n: c.n, date: a.dates[i] }));
      continue;
    }
    const s = all.find((x) => x.slug === o.slug);
    if (!s) fail(`no series ${o.slug} on the review site`);
    const frames = ((await (await get(`/api/selections/${o.from ?? o.slug}`)).json()) as { frames: import("./site/store.ts").FrameOut[] }).frames;
    // the size is read off the copy, once it is here
    const a = albumOfSeries(s, frames, o, () => ({ w: 0, h: 0 }));
    if (a.left.length) console.log(`  ${o.slug}: ${a.left.map((id) => `#${id}`).join(", ")} without a render, left out`);
    albums.set(o.slug, a.album);
    copies.push(...a.copies);
    for (const p of s!.posts) if (p.state === "published" && p.date) out.push({ slug: o.slug, n: p.n, date: p.date });
  }
  await makeCopies(dir, copies, async (name, to) => writeFileSync(to, new Uint8Array(await (await get(`/img/${name}`)).arrayBuffer())), tools.magick, (l) => console.log(l));
  for (const [slug, a] of albums) for (const p of a.photos) Object.assign(p, size(join(dir, slug, "m", p.file)));
  const home = homeOf(story, albums, out);
  for (const [slug, a] of albums) {
    writeJson(join(dir, slug, "album.json"), a);
    const cover = home.wide?.slug === slug ? home.wide.photo : a.photos[0];
    await openCard(tools.magick, join(dir, slug, "m", cover.file), join(dir, slug, "card.jpg"));
  }
  writeJson(join(dir, "open.json"), home);
  let given: unknown;
  if (existsSync(pinPlanPath())) {
    const plan: PinPlan = JSON.parse(readFileSync(pinPlanPath(), "utf8")), today = dayAt(Date.now());
    const words = new Map<string, PhotoWords>(Object.entries(existsSync(photoWordsPath()) ? JSON.parse(readFileSync(photoWordsPath(), "utf8")) : {}));
    const names = [...albums].flatMap(([slug, a]) => a.photos.map((p) => ({ key: `${slug}/${photoKey(p.file)}`, id: Number(photoKey(p.file).match(/(\d+)$/)?.[1]) })));
    const taken = readCatalog(names.map((n) => n.id).filter(Boolean)), towns = new Map(names.flatMap((n) => { const t = townOf(taken.get(n.id)?.places ?? []); return t ? [[n.key, t] as const] : []; }));
    // a photo the catalog has no place for takes the only place of its series
    for (const n of names) { const p = albums.get(n.key.split("/")[0])!.place; if (!towns.has(n.key) && ["Phuket", "Bangkok"].includes(p)) towns.set(n.key, `${p}, Thailand`); }
    const pins = planPins(plan, albums, words, towns, today), all = pins.boards.flatMap((b) => b.items);
    writeJson(join(dir, "pins.json"), pins);
    given = pins;
    writeFileSync(pinPlanPath(), JSON.stringify({ ...plan, out: pins.out }, null, 1));
    console.log(`pins: ${all.filter((p) => p.day <= today).length} of ${all.length} out, the last on ${all.map((p) => p.day).sort().at(-1)}`);
  }
  const host = process.env.ZERNO_SITE_SSH || "mrbzzz@100.96.179.125", port = process.env.ZERNO_SITE_SSH_PORT || "49222", to = `${host}:/srv/zerno-moments/data/_open/`;
  // the photos first, the lists that name them after, what is gone last
  for (const more of [["--exclude=*.json"], [], ["--delete"]]) execFileSync("rsync", ["-a", "-e", `ssh -p ${port}`, ...more, `${dir}/`, to], { stdio: "inherit" });
  // grain shows both queues with the photos as the page names them now
  const files = Object.fromEntries([...albums].flatMap(([slug, a]) => a.photos.map((p) => [`${slug}/${photoKey(p.file)}`, p.file])));
  const told = await fetch(`${cfg.url}/api/agent/open`, { method: "PUT", headers: { ...head, "content-type": "application/json" }, body: JSON.stringify({ files, ...(given ? { pins: given } : {}) }) });
  if (!told.ok) console.error(`the review site was not told of the queues: ${told.status}`);
  console.log(`open: ${albums.size} series, ${[...albums.values()].reduce((k, a) => k + a.photos.length, 0)} photos\n  ${OPEN_ORIGIN}`);
  return true;
}

/** The site's picks from the mirror of the last zerno site pull; none when it was never pulled. */
function siteForSeries(): SitePicks | undefined {
  const m = readMirror();
  if (!m) return undefined;
  return {
    picked: sitePicks(m),
    unpicked: m.decisions.filter((d) => d.flag !== 1).map((d) => d.id),
    rows: (ids) =>
      [...readCatalog(ids).values()].map((c) => ({ id: c.id, filename: basename(c.path), path: c.path, capturedIso: c.captured })),
  };
}

async function cmdSeries(sub: string | undefined, ref: string | undefined, rating: string | undefined): Promise<boolean> {
  const o = openOmaraw();
  const catalog = openCatalog(o);
  let changed = false;
  try {
    omarawPreflight(o);
    changed = true;
    const root = postsRoot();
    return await runSeries(sub, ref, { rating }, {
      catalog,
      root,
      exec: (cmd, args) => {
        execFileSync(cmd, args, { stdio: ["ignore", "ignore", "inherit"] });
      },
      identify,
      taken: () => takenDates(root, () => listBucketPosts(bucketClient(loadS3()), bucketPrefix(), log)),
      check: (dir, post, caption) => checkPost(dir, basename(dir), post, caption),
      now: () => new Date(),
      out: (m) => console.log(m),
      site: siteForSeries(),
    });
  } catch (e) {
    const line = stopLine(e, changed);
    throw line === null ? e : new Error(line);
  }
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
      rating: { type: "string" },
    },
  });
  if (!cmd || cmd === "--help" || cmd === "-h" || cmd === "help") {
    console.log(HELP[""]);
    return;
  }
  if (!(cmd in HELP)) fail(`unknown command ${cmd}\n\n${HELP[""]}`, 2);
  if (values.help) {
    console.log(HELP[cmd]);
    return;
  }
  const refused = refusal(cmd, { dryRun: values["dry-run"], check: values.check });
  if (refused) fail(refused);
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
    case "import":
      ok = await told("The import", () => cmdImport(ref), (fine) => ({ title: fine ? "The card is in the catalog" : "The import did not finish", text: fine ? "The places are next." : "The terminal says why." }));
      break;
    case "series":
      ok = await cmdSeries(positionals[0], positionals[1], values.rating);
      break;
    case "threads":
      ok = await cmdThreads(positionals[0], positionals[1]);
      break;
    case "open":
      ok = await cmdOpen(positionals[0]);
      break;
    case "moments":
      ok = await cmdMoments(positionals[0], positionals[1], positionals[2]);
      break;
    case "site":
      ok = await cmdSite(positionals[0], positionals[1], positionals.slice(2));
      break;
  }
  if (!ok) process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => fail((e as Error).message));
}

