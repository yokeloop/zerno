// Instagram's limits for a feed post, checked before anything leaves the
// laptop. Pure functions over what `magick identify` and fs report, so the
// tests feed them made-up frames.

import { execFileSync } from "node:child_process";
import { statSync } from "node:fs";
import { join } from "node:path";
import { FRAME_RE, POST_DIR_RE, STATUSES, folderFrames, type Post } from "./post.ts";

export const LIMITS = {
  minItems: 1,
  maxItems: 10,
  maxBytes: 8 * 1024 * 1024,
  minWidth: 320,
  // PHOTO_POST_MAX_WIDTH lifts the documented limit for a one-off size test
  maxWidth: Number(process.env.PHOTO_POST_MAX_WIDTH) || 1440,
  minAspect: 4 / 5,
  maxAspect: 1.91,
  maxCaption: 2200,
  maxHashtags: 5, // Instagram since 2025-12-18, caption and first comment together
};

export interface FrameInfo {
  name: string;
  format: string;
  width: number;
  height: number;
  colorspace: string;
  bytes: number;
}

export interface Report {
  errors: string[];
  warnings: string[];
}

export function identify(dir: string, name: string): FrameInfo {
  const path = join(dir, name);
  const out = execFileSync("magick", ["identify", "-format", "%m %w %h %[colorspace] %b\n", `${path}[0]`], { encoding: "utf8" });
  const [format, w, h, colorspace] = out.trim().split(/\s+/);
  return { name, format, width: Number(w), height: Number(h), colorspace, bytes: statSync(path).size };
}

export function hashtags(caption: string): string[] {
  return caption.match(/#[\p{L}\p{N}_]+/gu) ?? [];
}

export function captionLength(caption: string): number {
  return [...caption].length;
}

export function checkFrames(frames: FrameInfo[], stray: string[]): Report {
  const r: Report = { errors: [], warnings: [] };
  if (frames.length < LIMITS.minItems || frames.length > LIMITS.maxItems)
    r.errors.push(`frames ${frames.length}, need ${LIMITS.minItems}–${LIMITS.maxItems}`);
  for (const s of stray) r.errors.push(`${s}: name does not match NN-<name>.jpg`);
  for (const f of frames) {
    if (f.format !== "JPEG") r.errors.push(`${f.name}: format ${f.format}, need JPEG`);
    if (f.bytes > LIMITS.maxBytes) r.errors.push(`${f.name}: ${mb(f.bytes)} over 8 MB`);
    if (f.width < LIMITS.minWidth || f.width > LIMITS.maxWidth)
      r.errors.push(`${f.name}: width ${f.width}, need ${LIMITS.minWidth}–${LIMITS.maxWidth}`);
    const aspect = f.width / f.height;
    if (aspect < LIMITS.minAspect - 1e-3 || aspect > LIMITS.maxAspect + 1e-3)
      r.errors.push(`${f.name}: aspect ratio ${f.width}x${f.height} (${aspect.toFixed(3)}) outside 4:5 … 1.91:1`);
    if (f.colorspace !== "sRGB") r.warnings.push(`${f.name}: colour space ${f.colorspace}, not sRGB`);
  }
  // a carousel is cropped to the first frame's aspect
  if (frames.length > 1) {
    const first = frames[0].width / frames[0].height;
    const odd = frames.filter((f) => Math.abs(f.width / f.height - first) > 0.01).map((f) => f.name);
    if (odd.length) r.warnings.push(`aspect ratio differs from the first frame: ${odd.join(", ")} — Instagram will crop`);
  }
  return r;
}

export function checkCaption(caption: string | null): Report {
  const r: Report = { errors: [], warnings: [] };
  if (caption === null) {
    r.errors.push("no caption file");
    return r;
  }
  if (!caption.trim()) r.warnings.push("caption is empty");
  const len = captionLength(caption);
  if (len > LIMITS.maxCaption) r.errors.push(`caption ${len} characters, limit ${LIMITS.maxCaption}`);
  const tags = hashtags(caption).length;
  if (tags > LIMITS.maxHashtags) r.errors.push(`hashtags ${tags}, limit ${LIMITS.maxHashtags}`);
  return r;
}

export function checkShape(post: Post, dirBase: string, onDisk: string[]): Report {
  const r: Report = { errors: [], warnings: [] };
  const m = POST_DIR_RE.exec(dirBase);
  if (!m) r.errors.push(`folder ${dirBase} does not match NNN-<slug>`);
  if (!/^\d{3}$/.test(String(post.number))) r.errors.push(`number "${post.number}" — need three digits as a string`);
  else if (m && post.number !== m[1]) r.errors.push(`number ${post.number} does not match the folder ${dirBase}`);
  if (m && post.slug !== m[2]) r.errors.push(`slug "${post.slug}" does not match the folder ${dirBase}`);
  if (!STATUSES.includes(post.status)) r.errors.push(`status "${post.status}" — need ${STATUSES.join("|")}`);
  if (post.series !== null && typeof post.series !== "string") r.errors.push("series — a string or null");
  if (!Array.isArray(post.frames) || post.frames.some((f) => typeof f !== "string" || !FRAME_RE.test(f)))
    r.errors.push("frames — a list of names NN-<name>.jpg");
  else if (post.frames.join("\n") !== onDisk.join("\n")) {
    const msg = `frames in post.json (${post.frames.length}) do not match the frames in the folder (${onDisk.length})`;
    if (post.status === "draft") r.warnings.push(`${msg}: upload will update them`);
    else r.errors.push(msg);
  }
  if (typeof post.caption_file !== "string" || !post.caption_file) r.errors.push("caption_file — a file name");
  if (post.alt_text !== null) {
    if (typeof post.alt_text !== "object" || Array.isArray(post.alt_text)) r.errors.push("alt_text — an object frame → text, or null");
    else
      for (const [k, v] of Object.entries(post.alt_text)) {
        if (!post.frames.includes(k)) r.errors.push(`alt_text: frame ${k} is not in frames`);
        if (typeof v !== "string") r.errors.push(`alt_text[${k}] — a string`);
      }
  }
  if (post.urls !== null) {
    if (!Array.isArray(post.urls)) r.errors.push("urls — a list of URLs or null");
    else if (post.urls.length !== post.frames.length || post.urls.some((u, i) => !u.endsWith(`/${encodeURIComponent(post.frames[i])}`)))
      r.errors.push("urls do not match frames: upload needed");
  }
  if (!Array.isArray(post.history)) r.errors.push("history — a list of events");
  if (post.status === "queued" && Number.isNaN(Date.parse(String(post.publish_at ?? "")))) r.errors.push("status queued, but publish_at is missing or not a date");
  if (post.status === "published" && !post.instagram?.media_id) r.errors.push("status published, but no instagram.media_id");
  if (post.status !== "published" && post.instagram?.media_id) r.errors.push(`instagram.media_id is set, but status ${post.status}`);
  return r;
}

export interface FullCheck extends Report {
  frames: FrameInfo[];
  caption: string | null;
}

export function checkPost(dir: string, dirBase: string, post: Post, caption: string | null): FullCheck {
  const { frames: names, stray } = folderFrames(dir);
  const frames = names.map((n) => identify(dir, n));
  const parts = [checkShape(post, dirBase, names), checkFrames(frames, stray), checkCaption(caption)];
  return {
    errors: parts.flatMap((p) => p.errors),
    warnings: parts.flatMap((p) => p.warnings),
    frames,
    caption,
  };
}

export function mb(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}
