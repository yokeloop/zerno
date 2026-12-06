// One post = one folder <NNN>-<slug>/ with NN-<name>.jpg frames, caption.txt
// and post.json. This module finds the folder, reads and writes post.json and
// appends history events; it never talks to the network.

import { existsSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

export const STATUSES = ["draft", "approved", "queued", "published"] as const;
export type Status = (typeof STATUSES)[number];

export interface InstagramBlock {
  media_id: string | null;
  permalink: string | null;
  container_id: string | null;
  children: string[];
  published_at: string | null;
}

export interface HistoryEvent {
  at: string;
  event: string;
  [key: string]: unknown;
}

export interface Post {
  number: string;
  slug: string;
  series: string | null;
  status: Status;
  frames: string[];
  caption_file: string;
  alt_text: Record<string, string> | null;
  urls: string[] | null;
  // UTC instant a queued post goes out at (photo-post schedule)
  publish_at?: string | null;
  instagram: InstagramBlock | null;
  // stage 3: Threads; kept null until the tool learns to post there
  threads: unknown;
  history: HistoryEvent[];
  [key: string]: unknown;
}

export const POST_DIR_RE = /^(\d{3})-([a-z0-9]+(?:-[a-z0-9]+)*)$/;
export const FRAME_RE = /^\d{2}-.+\.jpe?g$/i;

export function now(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function listPostDirs(root: string): string[] {
  if (!existsSync(root)) return [];
  return readdirSync(root)
    .filter((n) => POST_DIR_RE.test(n) && statSync(join(root, n)).isDirectory())
    .sort();
}

export function nextNumber(root: string): string {
  const max = listPostDirs(root).reduce((m, n) => Math.max(m, Number(n.slice(0, 3))), 0);
  return String(max + 1).padStart(3, "0");
}

// <post> is a folder path, NNN or NNN-slug
export function resolvePost(root: string, ref: string): string {
  if (ref.includes("/") || ref === "." || ref === "..") {
    const dir = resolve(ref);
    if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new Error(`нет папки ${dir}`);
    return dir;
  }
  const dirs = listPostDirs(root);
  const hits = /^\d{1,3}$/.test(ref)
    ? dirs.filter((d) => d.slice(0, 3) === ref.padStart(3, "0"))
    : dirs.filter((d) => d === ref);
  if (hits.length === 0) throw new Error(`пост ${ref} не найден в ${root}`);
  if (hits.length > 1) throw new Error(`номер ${ref} у нескольких папок: ${hits.join(", ")}`);
  return join(root, hits[0]);
}

export function folderFrames(dir: string): { frames: string[]; stray: string[] } {
  const jpgs = readdirSync(dir).filter((n) => /\.jpe?g$/i.test(n) && n !== "preview.jpg").sort();
  return { frames: jpgs.filter((n) => FRAME_RE.test(n)), stray: jpgs.filter((n) => !FRAME_RE.test(n)) };
}

export function emptyPost(number: string, slug: string, series: string | null): Post {
  return {
    number,
    slug,
    series,
    status: "draft",
    frames: [],
    caption_file: "caption.txt",
    alt_text: null,
    urls: null,
    instagram: null,
    threads: null,
    history: [],
  };
}

// Fill the fields an older post.json (002, written by hand) does not have,
// without dropping anything it does have.
export function normalize(raw: any, dir: string): Post {
  const m = POST_DIR_RE.exec(basename(dir));
  const p: Post = {
    ...emptyPost(m?.[1] ?? "", m?.[2] ?? "", null),
    ...raw,
  };
  if (raw.instagram) {
    p.instagram = {
      media_id: null,
      permalink: null,
      container_id: null,
      children: [],
      published_at: raw.published_at ?? null,
      ...raw.instagram,
    };
  }
  if (!Array.isArray(p.history)) p.history = [];
  return p;
}

export function postPath(dir: string): string {
  return join(dir, "post.json");
}

export function hasPost(dir: string): boolean {
  return existsSync(postPath(dir));
}

export function readPost(dir: string): Post {
  const path = postPath(dir);
  if (!existsSync(path)) throw new Error(`нет ${path}: сначала photo-post new <slug>`);
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    throw new Error(`${path}: не JSON: ${(e as Error).message}`);
  }
  return normalize(raw, dir);
}

export function writePost(dir: string, post: Post): void {
  const path = postPath(dir);
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(post, null, 2) + "\n");
  renameSync(tmp, path);
}

export function addEvent(post: Post, event: string, details: Record<string, unknown> = {}): void {
  post.history.push({ at: now(), event, ...details });
}

export function readCaption(dir: string, post: Post): string {
  const path = join(dir, post.caption_file || "caption.txt");
  if (!existsSync(path)) throw new Error(`нет ${path}`);
  return readFileSync(path, "utf8").replace(/\s+$/, "");
}

export function dirName(post: Post): string {
  return `${post.number}-${post.slug}`;
}
