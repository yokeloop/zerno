// zerno site queue: the posts the photographer approved on the site go into the publishing
// queue, the ones they asked to take off come back, and the site hears what the timer on
// dirac has published since. The approval on the site is the photographer's word: it names
// the revision and the day, and only that revision on that day is carried. The frames are
// the very renders the photographer looked at, checked by their version.

import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addEvent, emptyPost, folderFrames, hasPost, listPostDirs, nextNumber, readPost, writePost, type Post } from "../post.ts";
import { formatLocal, zonedToUtc } from "../schedule.ts";
import { exportFinal } from "../series/export.ts";
import { nn, postText, type PostFrame, type Published, type Series, type SeriesPost } from "./compose.ts";

export interface QueueDeps {
  root: string;
  /** ~/.cache/zerno/site: <id>-export.jpg and <id>-r.jpg of the last render */
  cache: string;
  series: () => Promise<Series[]>;
  settle: (slug: string, n: number, to: { state: "queued" | "draft" | "published"; rev?: number; dir?: string; permalink?: string | null }) => Promise<void>;
  bucket: () => Promise<{ dir: string; post: Post }[]>;
  exec: (cmd: string, args: string[]) => void;
  /** OmaRAW renders the frame as it stands in the catalog, 2400 px on the long side */
  render: (id: number, out: string) => void;
  upload: (dir: string) => Promise<unknown>;
  approve: (dir: string) => Promise<unknown>;
  schedule: (dir: string, date: string, time: string) => Promise<unknown>;
  unschedule: (dir: string) => Promise<unknown>;
  pull: () => Promise<unknown>;
  out: (line: string) => void;
}

const version = (file: string) => createHash("sha1").update(readFileSync(file)).digest("hex").slice(0, 10);

/** The full-size render the site's version `rv` was made from, or null when the cache holds another one. */
export function cachedExport(cache: string, f: Pick<PostFrame, "id" | "rv">): string | null {
  const big = join(cache, `${f.id}-export.jpg`), small = join(cache, `${f.id}-r.jpg`);
  if (!f.rv || !existsSync(big) || !existsSync(small)) return null;
  return version(small) === f.rv && statSync(big).mtimeMs <= statSync(small).mtimeMs ? big : null;
}

/** The post's folder with exactly what was approved: frames in order, caption.txt, post.json as a draft. */
export function buildFolder(deps: Pick<QueueDeps, "root" | "cache" | "exec" | "render" | "out">, s: Series, p: SeriesPost): string {
  const slug = `${s.slug}-${nn(p.n)}`;
  const name = p.dir ?? listPostDirs(deps.root).find((d) => d.slice(4) === slug) ?? `${nextNumber(deps.root)}-${slug}`;
  const dir = join(deps.root, name);
  const had = existsSync(dir) && hasPost(dir) ? readPost(dir) : null;
  if (had && (had.status === "published" || had.status === "queued")) throw new Error(`${name} is ${had.status} already`);
  mkdirSync(dir, { recursive: true });
  const names = p.frames.map((f, i) => `${nn(i + 1)}-${f.id}-${f.rv}.jpg`); // the version keeps a changed frame off Cloudflare's old copy
  p.frames.forEach((f, i) => {
    let from = cachedExport(deps.cache, f);
    if (!from) {
      deps.out(`  #${f.id}: no export of render ${f.rv} here, OmaRAW renders it again`);
      from = join(deps.cache, `${f.id}-again.jpg`);
      deps.render(f.id, from);
    }
    const tmp = join(deps.cache, `${f.id}-final.jpg`);
    exportFinal(deps, from, tmp);
    copyFileSync(tmp, join(dir, names[i]));
    unlinkSync(tmp);
  });
  const { frames, stray } = folderFrames(dir);
  for (const x of [...frames, ...stray]) if (!names.includes(x)) unlinkSync(join(dir, x));
  writeFileSync(join(dir, "caption.txt"), `${postText(s.title, p)}\n`);
  const post: Post = { ...(had ?? emptyPost(name.slice(0, 3), name.slice(4), s.slug)), status: "draft", frames: names, urls: null, publish_at: null, site: { series: s.slug, n: p.n, rev: p.rev } };
  addEvent(post, had ? "rebuilt" : "created", { by: "site", rev: p.rev });
  writePost(dir, post);
  return dir;
}

/** Everything the site and the queue have to tell each other; returns false when a post was left behind. */
export async function runQueue(deps: QueueDeps): Promise<boolean> {
  let ok = true;
  await deps.pull();
  const bucket = new Map((await deps.bucket()).map((e) => [e.dir, e.post]));
  const all = await deps.series();
  let moved = 0;
  for (const s of all)
    for (const p of s.posts) {
      const label = `${s.title} · ${nn(p.n)}`;
      try {
        if (p.state === "queued" && p.dir) {
          const there = bucket.get(p.dir);
          if (there?.status === "published") {
            await deps.settle(s.slug, p.n, { state: "published", permalink: there.instagram?.permalink ?? null });
            deps.out(`${label}: published ${there.instagram?.permalink ?? ""}`);
            moved++;
          } else if (there?.status === "approved" && there.history.at(-1)?.event !== "approved" && !p.off) {
            // the publisher gave it back: its time went by, or Instagram refused it
            const why = there.history.at(-1)!;
            await deps.settle(s.slug, p.n, { state: "draft" });
            deps.out(`${label}: did not go out (${why.event}${why.reason ? `: ${why.reason}` : ""}), a draft again: the photographer chooses a new time`);
            moved++;
          } else if (p.off) {
            // a run that stopped half way may have taken it off already
            if (there?.status === "queued") await deps.unschedule(join(deps.root, p.dir));
            await deps.settle(s.slug, p.n, { state: "draft" });
            deps.out(`${label}: off the queue, a draft again`);
            moved++;
          }
        } else if (p.state === "approved") {
          const slug = `${s.slug}-${nn(p.n)}`;
          const mine = [...bucket].find(([d]) => d === p.dir || d.slice(4) === slug);
          const tag = mine?.[1].site as { rev?: number } | undefined;
          if (mine && mine[1].status === "queued" && tag?.rev === p.rev && mine[1].publish_at === zonedToUtc(p.date!, p.time)) {
            // queued by a run that stopped before it could tell the site
            await deps.settle(s.slug, p.n, { state: "queued", rev: p.rev, dir: mine[0] });
          } else {
            const dir = buildFolder(deps, s, p);
            await deps.upload(dir);
            await deps.approve(dir);
            await deps.schedule(dir, p.date!, p.time);
            const name = dir.slice(deps.root.length + 1);
            bucket.set(name, readPost(dir));
            await deps.settle(s.slug, p.n, { state: "queued", rev: p.rev, dir: name });
          }
          deps.out(`${label}: in the queue for ${p.date} ${p.time}`);
          moved++;
        }
      } catch (e) {
        ok = false;
        deps.out(`  ERROR: ${label}: ${(e as Error).message} — left as it was on the site`);
      }
    }
  if (!moved && ok) deps.out("nothing approved on the site waits for the queue");
  return ok;
}

/** Published posts with their folders here, for the site's queue and profile grid; covers are 400 px copies. */
export function publishedHere(root: string, cache: string, exec: QueueDeps["exec"]): { list: Published[]; covers: string[] } {
  const list: Published[] = [];
  const covers: string[] = [];
  mkdirSync(cache, { recursive: true });
  for (const d of listPostDirs(root)) {
    const dir = join(root, d);
    if (!hasPost(dir)) continue;
    const p = readPost(dir);
    if (p.status !== "published" || !p.instagram?.published_at || !p.frames.length) continue;
    const caption = existsSync(join(dir, p.caption_file)) ? readFileSync(join(dir, p.caption_file), "utf8") : "";
    list.push({ number: p.number, title: caption.split("\n")[0].trim().slice(0, 120) || p.slug, date: formatLocal(p.instagram.published_at).slice(0, 10), permalink: p.instagram.permalink });
    const cover = join(cache, `p${p.number}-s.jpg`);
    if (!existsSync(cover)) {
      exec("magick", [join(dir, p.frames[0]), "-resize", "400x400^>", "-strip", "-quality", "78", `${cover}.tmp.jpg`]);
      renameSync(`${cover}.tmp.jpg`, cover);
    }
    covers.push(cover);
  }
  return { list, covers };
}
