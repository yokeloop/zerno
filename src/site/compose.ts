// A post of a series as the photographer composes it on the site, in pure functions the
// server, the page and `zerno site queue` share: the caption put together from its parts,
// the hashtags, the planned dates and what still stands between a post and its approval.

export type PostState = "draft" | "approved" | "queued" | "published";

export const POST_FRAMES = 10;
export const MAX_TAGS = 5; // Instagram since 2025-12-18
export const MAX_CAPTION = 2200;
export const POST_TIME = "16:20"; // the usual time, Asia/Bangkok; the photographer may set another per post

export interface PostFrame {
  id: number;
  file: string;
  captured: string;
  place: string;
  /** version of the base copy (<id>-s.jpg, <id>-m.jpg) */
  v: string;
  /** version of the render from the RAF, null when the frame was never rendered */
  rv: string | null;
  edit_state: "pending" | "applied" | null;
}

export interface SeriesPost {
  n: number;
  /** grows with every change: an approval names the revision it saw */
  rev: number;
  name: string;
  caption: string;
  place: string;
  tags: string[];
  frames: PostFrame[];
  state: PostState;
  /** the day the photographer chose or approved, null while it is only planned */
  date: string | null;
  /** HH:MM in Asia/Bangkok, in steps of ten minutes: how often the timer on dirac looks */
  time: string;
  /** `date`, or the next free day when there is none */
  plan: string;
  /** the photographer asked to take the post off the queue; the agent does it */
  off: boolean;
  /** <NNN>-<slug> once the agent made the post's folder */
  dir: string | null;
  permalink: string | null;
}

export interface Series {
  slug: string;
  title: string;
  idea: string;
  /** hashtags the posts choose from */
  pool: string[];
  posts: SeriesPost[];
}

/** A post already on Instagram, for the queue's past and the profile grid. */
export interface Published {
  number: string;
  title: string;
  date: string;
  permalink: string | null;
}

/** A selection published as a page of its own (moments.x9b.dev) and not on Instagram (photographer, 2026-12-24). */
export interface Page {
  /** the selection it was made of */
  slug: string;
  title: string;
  url: string;
  /** behind a password, or open to anybody with the link */
  locked: boolean;
  /** the day it came out, in Bangkok */
  date: string;
  photos: number;
}
/** A page as the site shows it: with five frames for its card. */
export interface PageOut extends Page { covers: PostFrame[] }

export const nn = (n: number): string => String(n).padStart(2, "0");

/** "Silent Voice of Asia · 03 · The market" */
export const firstLine = (title: string, n: number, name: string): string => [title, nn(n), name.trim()].filter(Boolean).join(" · ");

export const countTags = (text: string): number => (text.match(/#[\p{L}\p{N}_]+/gu) ?? []).length;

/** "  Street Photography " → "#streetphotography"; null when nothing is left of it. */
export function cleanTag(raw: string): string | null {
  const t = raw.toLowerCase().replace(/[^\p{L}\p{N}_]/gu, "");
  return t && !/^\d+$/.test(t) ? `#${t}` : null;
}

/** The whole caption as Instagram gets it. */
export function postText(title: string, p: Pick<SeriesPost, "n" | "name" | "caption" | "place" | "tags">): string {
  return [firstLine(title, p.n, p.name), p.caption.trim(), p.place.trim(), p.tags.join(" ")].filter(Boolean).join("\n\n");
}

export const isDate = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;

export const nextDay = (d: string): string => new Date(Date.parse(d) + 86_400_000).toISOString().slice(0, 10);

/** Today in Asia/Bangkok (UTC+7, no summer time). */
export const bangkokDay = (at: Date): string => new Date(at.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);

export const isTime = (t: unknown): t is string => typeof t === "string" && /^([01]\d|2[0-3]):[0-5]0$/.test(t);

/** The first day `time` can still happen on: tomorrow once it is over today. */
export function firstDay(at: Date, time: string = POST_TIME): string {
  const local = new Date(at.getTime() + 7 * 3_600_000).toISOString();
  return local.slice(11, 16) < time ? local.slice(0, 10) : nextDay(local.slice(0, 10));
}

/**
 * A day for every post: its own date while that can still happen, else the next free day after
 * the post before it, tomorrow at the earliest. `taken` are days other posts already hold.
 */
export function planDates(posts: { state: PostState; date: string | null; time?: string }[], taken: string[], at: Date): string[] {
  const fixed = (p: (typeof posts)[number]) => p.date !== null && (p.state !== "draft" || p.date >= firstDay(at, p.time));
  const busy = new Set([...taken, ...posts.filter(fixed).map((p) => p.date!)]);
  let last = bangkokDay(at);
  return posts.map((p) => {
    let d = p.date!;
    if (!fixed(p)) {
      d = nextDay(last);
      while (busy.has(d)) d = nextDay(d);
      busy.add(d);
    }
    if (d > last) last = d;
    return d;
  });
}

/** What keeps a post from being approved, one line each; empty when it is ready. */
export function problems(title: string, p: SeriesPost): string[] {
  const out: string[] = [];
  if (p.frames.length !== POST_FRAMES) out.push(`${p.frames.length} frames, a post has ${POST_FRAMES}`);
  if (!p.name.trim()) out.push("no title");
  if (!p.place.trim()) out.push("no place");
  if (!p.tags.length) out.push("no hashtags");
  const text = postText(title, p);
  const tags = countTags(text);
  if (tags > MAX_TAGS) out.push(`${tags} hashtags with the ones in the text, Instagram takes ${MAX_TAGS}`);
  if ([...text].length > MAX_CAPTION) out.push(`the caption is ${[...text].length} characters, Instagram takes ${MAX_CAPTION}`);
  const at = (f: PostFrame) => p.frames.indexOf(f) + 1;
  const wait = p.frames.filter((f) => f.edit_state === "pending");
  if (wait.length) out.push(`${wait.length === 1 ? `frame ${at(wait[0])} has an edit` : `frames ${wait.map(at).join(", ")} have edits`} the agent has not rendered yet`);
  const bare = p.frames.filter((f) => !f.rv && f.edit_state !== "pending");
  if (bare.length) out.push(`${bare.length === 1 ? "frame" : "frames"} ${bare.map(at).join(", ")} ${bare.length === 1 ? "has" : "have"} no render from the RAF`);
  return out;
}
