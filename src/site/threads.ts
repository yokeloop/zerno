// The queue of Threads, next to the posts of Instagram and apart from them (photographer, 2026-12-29):
// up to twenty photos a post, twice a day. A post has no day of its own: the approved ones take the
// coming slots in their order, so none is ever late. Shared by the site, its page and src/threads/tick.ts.

/** Asia/Bangkok */
export const SLOTS = ["13:00", "16:20"];
export const MAX_PHOTOS = 20, MAX_TEXT = 500, MAX_TOPIC = 50;
/** a slot is used up to an hour after its time: the publisher may have been away */
export const LATE_MS = 60 * 60_000;

export type ThreadState = "draft" | "approved" | "publishing" | "published" | "failed";
/** `key` is "<series>/<photo>" of the open page and outlives a render, `file` is its name there now */
export interface ThreadPhoto { key: string; file: string; alt: string }
export interface ThreadIn { name: string; text: string; topic: string; photos: ThreadPhoto[] }
export interface ThreadStats { views: number; likes: number; replies: number; reposts: number; quotes: number; shares: number }
export interface ThreadPost extends ThreadIn {
  n: number;
  state: ThreadState;
  /** goes up with every change: Approve names the one the photographer saw */
  rev: number;
  /** the slot it went out in, "2026-12-30 13:00" */
  slot: string | null;
  permalink: string | null;
  error: string | null;
  tries: number;
  stats: ThreadStats | null;
  /** the slot it will take, for a post that waits */
  plan?: string;
}

const local = (ms: number): string => new Date(ms + 7 * 3_600_000).toISOString().slice(0, 16).replace("T", " ");
export const slotMs = (slot: string): number => Date.parse(`${slot.replace(" ", "T")}:00+07:00`);

/** The coming slots, the first one after `now`. */
export function comingSlots(now: number, count: number): string[] {
  const out: string[] = [];
  for (let d = 0; out.length < count; d++) {
    const day = local(now + d * 86_400_000).slice(0, 10);
    for (const t of SLOTS) if (slotMs(`${day} ${t}`) > now && out.length < count) out.push(`${day} ${t}`);
  }
  return out;
}

/** The slot whose time has come and is not over yet. */
export function openSlot(now: number): string | null {
  for (const d of [0, -1]) {
    const day = local(now + d * 86_400_000).slice(0, 10);
    for (const t of [...SLOTS].reverse()) {
      const late = now - slotMs(`${day} ${t}`);
      if (late >= 0 && late <= LATE_MS) return `${day} ${t}`;
    }
  }
  return null;
}

/** Every waiting post with the slot it will take: the approved ones first, the drafts after them. */
export function planned(posts: ThreadPost[], now: number): ThreadPost[] {
  const wait = [...posts.filter((p) => p.state === "approved"), ...posts.filter((p) => p.state === "draft")];
  const slots = comingSlots(now, wait.length), at = new Map(wait.map((p, i) => [p.n, slots[i]]));
  return posts.map((p) => (at.has(p.n) ? { ...p, plan: at.get(p.n) } : p));
}

/** Throws when Threads would refuse the post, or the public would read something that is not English. */
export function checkThread(p: any): ThreadIn {
  const bad = (what: string) => Object.assign(new Error(`thread: ${what}`), { code: 400 });
  const foreign = (s: string) => /[^\u0000-\u024f\u2010-\u2026\n]/.test(s);
  for (const k of ["name", "text", "topic"]) if (typeof p?.[k] !== "string" || foreign(p[k])) throw bad(`${k} is a text in English`);
  if (!p.name.trim()) throw bad("no name");
  if (Buffer.byteLength(p.text) > MAX_TEXT) throw bad(`the text is longer than ${MAX_TEXT}`);
  if (p.topic.length > MAX_TOPIC || /[.&#]/.test(p.topic)) throw bad(`a topic has at most ${MAX_TOPIC} characters and no . & #`);
  if (!Array.isArray(p.photos) || p.photos.length < 2 || p.photos.length > MAX_PHOTOS) throw bad(`2 to ${MAX_PHOTOS} photos`);
  for (const f of p.photos) if (!/^[a-z0-9-]+\/[A-Za-z0-9-]+$/.test(f?.key) || !/^[A-Za-z0-9-]+\.jpg$/.test(f.file) || typeof f.alt !== "string" || foreign(f.alt) || f.alt.length > 1000) throw bad(`photo ${f?.key}`);
  if (new Set(p.photos.map((f: ThreadPhoto) => f.key)).size !== p.photos.length) throw bad("a photo twice");
  return { name: p.name.trim(), text: p.text.trim(), topic: p.topic.trim(), photos: p.photos.map((f: ThreadPhoto) => ({ key: f.key, file: f.file, alt: f.alt })) };
}
