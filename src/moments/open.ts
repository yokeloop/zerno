// The photographer's own page on the open internet (helios-m42.x9b.dev): the series of the
// review site whole, the picked frames and those of the posts, to look at only. What is open, the
// words and the links are in ~/.local/state/zerno/open.json, written on the photographer's word;
// `zerno open push` makes the folder and copies it to fermi. The server: src/moments/server.ts.

import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { Series } from "../site/compose.ts";
import type { FrameOut } from "../site/store.ts";
import type { Photo } from "./server.ts";

const run = promisify(execFile);

/** What only the photographer knows. */
export interface OpenStory {
  name: string;
  about: string[];
  links: { name: string; url: string; as: string }[];
  /** the frame over the home page: a series and a frame of it */
  wide?: { slug: string; photo: string };
  /** the open series in their order; `from` is the selection its picks come from when it is named otherwise */
  series: { slug: string; from?: string; /** frames shown though not picked: the wide ones */ also?: number[]; /** picked, but not for everybody */ without?: number[]; /** made before the review site: post folders whose name holds this word */ folders?: string; title?: string; lead?: string; place?: string }[];
}
export interface Chapter { n: number; name: string; text: string; url?: string; count: number }
export interface OpenAlbum { title: string; lead: string; place: string; from: string; to: string; photos: Photo[]; chapters: Chapter[]; /** the one post of a series without chapters: its address, "" while it waits */ post?: string }
export interface OpenHome {
  name: string; about: string[]; links: OpenStory["links"]; wide?: { slug: string; photo: Photo };
  latest: { slug: string; n: number; title: string; name: string; date: string; cover: Photo }[];
  series: { slug: string; title: string; place: string; from: string; to: string; count: number; strip: Photo[] }[];
}
/** A picture to fetch and where its copies go. */
export interface Copy { slug: string; file: string; source: string }

export const openStoryPath = (): string => join(process.env.ZERNO_STATE || join(process.env.XDG_STATE_HOME || join(homedir(), ".local/state"), "zerno"), "open.json");
export const openDir = (): string => join(process.env.ZERNO_MOMENTS_CACHE || join(homedir(), ".cache/zerno/moments"), "_open");

const WIDER = new Set(["Thailand", "Laos", "Indonesia", "Patong", "Bang Wad", "Old Town", "Phuket Old Town", "Mae Dad Noi"]);
/** The towns out of the places of the posts: "Old Town, Phuket, Thailand" is Phuket. */
export function townsOf(places: string[]): string {
  const out: string[] = [];
  for (const p of places) {
    if (/Phuket/.test(p) && !out.includes("Phuket")) out.push("Phuket");
    for (const c of p.split(/ · |, | and /).map((x) => x.trim())) if (c && !out.includes(c) && !WIDER.has(c)) out.push(c);
  }
  return out.join(", ");
}

/**
 * One series: its posts in the photographer's order as chapters, then what never was in a post.
 * A series of one post is one run in the order of the day, its wide frames in their place.
 */
export function albumOfSeries(s: Series, frames: FrameOut[], o: OpenStory["series"][number], sizes: (id: number, rv: string) => { w: number; h: number }): { album: OpenAlbum; copies: Copy[]; left: number[] } {
  const without = new Set(o.without), also = new Set(o.also), byId = new Map(frames.map((f) => [f.id, f as { id: number; captured: string; rv: string | null; flag: number }]));
  for (const p of s.posts) for (const f of p.frames) byId.set(f.id, { ...f, flag: 1 });
  const left: number[] = [], copies: Copy[] = [], photo = new Map<number, Photo>();
  const open = [...byId.values()].filter((f) => (f.flag === 1 || also.has(f.id)) && !without.has(f.id)).sort((a, b) => a.captured.localeCompare(b.captured) || a.id - b.id);
  for (const f of open) {
    if (!f.rv) { left.push(f.id); continue; }
    // the name carries the render: a browser may keep the file for good
    const file = `${f.id}-${f.rv}.jpg`;
    photo.set(f.id, { file, ...sizes(f.id, f.rv), taken: f.captured.slice(0, 10) });
    copies.push({ slug: s.slug, file, source: `${f.id}-r-${f.rv}.jpg` });
  }
  const many = s.posts.length > 1, inPosts = new Set(s.posts.flatMap((p) => p.frames.map((f) => f.id)));
  const chapters: Chapter[] = [], photos: Photo[] = [];
  if (many) {
    for (const p of s.posts) {
      const own = p.frames.flatMap((f) => photo.get(f.id) ?? []);
      if (own.length) chapters.push({ n: p.n, name: p.name, text: p.caption.trim(), count: own.length, ...(p.permalink && { url: p.permalink }) });
      photos.push(...own);
    }
    for (const f of open) if (!inPosts.has(f.id) && photo.has(f.id)) photos.push(photo.get(f.id)!);
  } else for (const f of open) if (photo.has(f.id)) photos.push(photo.get(f.id)!);
  const days = photos.map((p) => p.taken).sort();
  return {
    album: { title: o.title ?? s.title, lead: o.lead ?? s.idea, place: o.place ?? townsOf(s.posts.map((p) => p.place)), from: days[0], to: days.at(-1)!, photos, chapters, ...(!many && { post: s.posts[0]?.permalink ?? "" }) },
    copies,
    left,
  };
}

/** The frames of the strip: those that open the posts, then the next ones, a wide one early. */
export function stripOf(a: OpenAlbum, n = 12): Photo[] {
  const wide = a.photos.filter((p) => p.w / p.h >= 2);
  let list = a.photos.filter((p) => !wide.includes(p));
  if (a.chapters.length > 3) {
    let at = 0;
    const heads = a.chapters.map((c) => { const p = a.photos[at]; at += c.count; return p; });
    list = [...heads, ...list.filter((p) => !heads.includes(p))];
  }
  if (wide.length) list.splice(3, 0, wide[Math.floor(wide.length / 2)]);
  return list.slice(0, n);
}

/** A series made before the review site: the folders of its posts, already published. */
export function albumOfFolders(root: string, word: string, o: OpenStory["series"][number], captured: (id: number) => string | undefined, size: (file: string) => { w: number; h: number }): { album: OpenAlbum; copies: Copy[]; dates: string[] } {
  const chapters: Chapter[] = [], photos: Photo[] = [], copies: Copy[] = [], places: string[] = [], dates: string[] = [];
  for (const d of readdirSync(root).filter((x) => new RegExp(`^\\d{3}-${word}-\\d\\d-`).test(x)).sort()) {
    const post = JSON.parse(readFileSync(join(root, d, "post.json"), "utf8"));
    if (post.status !== "published") continue;
    const n = Number(d.slice(3).match(/-(\d\d)-/)![1]);
    const lines = readFileSync(join(root, d, "caption.txt"), "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
    for (const f of post.frames as string[]) {
      const file = `${String(n).padStart(2, "0")}-${f}`, id = Number(f.match(/^\d\d-(\d+)/)?.[1]);
      photos.push({ file, ...size(join(root, d, f)), taken: (captured(id) ?? post.instagram.published_at).slice(0, 10) });
      copies.push({ slug: o.slug, file, source: join(root, d, f) });
    }
    chapters.push({ n, name: lines[0].split(" · ").at(-1)!, text: lines[1] ?? "", url: post.instagram.permalink, count: post.frames.length });
    places.push(...lines.slice(2).filter((l) => /Thailand|Indonesia|Laos|Bali|Phuket|Bangkok/.test(l) && !/“/.test(l)));
    dates.push(post.instagram.published_at.slice(0, 10));
  }
  if (!photos.length) throw new Error(`no published posts ${word} in ${root}`);
  const days = photos.map((p) => p.taken).sort();
  return { album: { title: o.title ?? o.slug, lead: o.lead ?? "", place: o.place ?? townsOf(places), from: days[0], to: days.at(-1)!, photos, chapters }, copies, dates };
}

/** The home page out of the open albums; `out` names the day a post came out. */
export function homeOf(story: OpenStory, albums: Map<string, OpenAlbum>, out: { slug: string; n: number; date: string }[]): OpenHome {
  const latest = [...out].sort((a, b) => b.date.localeCompare(a.date) || b.n - a.n).slice(0, 14).flatMap(({ slug, n, date }) => {
    const a = albums.get(slug)!;
    let at = 0;
    for (const c of a.chapters) {
      if (c.n === n) return [{ slug, n, title: a.title, name: c.name, date, cover: a.photos[at] }];
      at += c.count;
    }
    return a.photos.length ? [{ slug, n, title: a.place, name: a.title, date, cover: a.photos[0] }] : [];
  });
  const wide = story.wide && albums.get(story.wide.slug)?.photos.find((p) => p.file.startsWith(`${story.wide!.photo}-`));
  return {
    name: story.name, about: story.about, links: story.links, ...(wide && { wide: { slug: story.wide!.slug, photo: wide } }), latest,
    series: story.series.map(({ slug }) => { const a = albums.get(slug)!; return { slug, title: a.title, place: a.place, from: a.from, to: a.to, count: a.photos.length, strip: stripOf(a) }; }),
  };
}

/** The copies for the page, without the camera's own words (EXIF names its serial number). */
export async function makeCopies(dir: string, copies: Copy[], fetchTo: (name: string, to: string) => Promise<void>, magick: string, out: (l: string) => void): Promise<void> {
  const todo = copies.filter((c) => !["m", "s"].every((z) => existsSync(join(dir, c.slug, z, c.file))));
  for (const c of copies) for (const z of ["m", "s"]) mkdirSync(join(dir, c.slug, z), { recursive: true });
  let k = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let c = todo.shift(); c; c = todo.shift()) {
      const m = join(dir, c.slug, "m", c.file), s = join(dir, c.slug, "s", c.file), raw = `${m}.src`;
      if (!c.source.startsWith("/")) await fetchTo(c.source, raw);
      await run(magick, [c.source.startsWith("/") ? c.source : raw, "-resize", "1600x1600>", "-strip", "-interlace", "Plane", "-quality", "86", `${m}.tmp.jpg`]);
      await run(magick, [`${m}.tmp.jpg`, "-resize", "800x800>", "-quality", "80", `${s}.tmp.jpg`]);
      await run("mv", [`${s}.tmp.jpg`, s]);
      await run("mv", [`${m}.tmp.jpg`, m]);
      rmSync(raw, { force: true });
      if (++k % 100 === 0) out(`  ${k} photos copied`);
    }
  }));
  // what is no longer open leaves the folder too
  const keep = new Map<string, Set<string>>();
  for (const c of copies) keep.set(c.slug, (keep.get(c.slug) ?? new Set()).add(c.file));
  for (const slug of readdirSync(dir)) {
    if (!existsSync(join(dir, slug, "m"))) continue;
    if (!keep.has(slug)) { rmSync(join(dir, slug), { recursive: true }); continue; }
    for (const z of ["m", "s"]) for (const f of readdirSync(join(dir, slug, z))) if (!keep.get(slug)!.has(f)) rmSync(join(dir, slug, z, f));
  }
}

/** What a messenger shows under a link: 1200×630 out of one photo. */
export const card = (magick: string, from: string, to: string): Promise<unknown> => run(magick, [from, "-resize", "1200x630^", "-gravity", "center", "-extent", "1200x630", "-strip", "-quality", "84", to]);
export const writeJson = (path: string, x: unknown): void => writeFileSync(path, JSON.stringify(x));
