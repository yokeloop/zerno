// A family album for moments.x9b.dev: the picked frames of a selection as full-size JPEG
// from OmaRAW, two smaller copies for the page, two archives, one password. The files
// are made in ~/.cache/zerno/moments/<slug> and copied to fermi over ssh; the public
// server only reads them. RAF never leave einstein.

import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { Omaraw } from "../omaraw.ts";
import type { FrameOut } from "../site/store.ts";
import { makeAuth, type Album, type Auth, type Photo } from "./server.ts";

const run = promisify(execFile);
const COPIES = [["m", 2048, 86], ["s", 640, 78]] as const;
const PLACES = ["Бали", "Бангкок", "Пхукет", "Чиангмай", "Вьентьян", "Удонтхани"];

/** The one place a person would name, out of the catalog's keywords; empty when none is sure. */
export const placeOf = (keywords: string): string => PLACES.find((p) => keywords.split(", ").includes(p)) ?? "";

/** 2026-10-23-1344-1772.jpg: a folder of them stands in the order of the days. */
export const nameOf = (f: { id: number; captured: string }): string => `${f.captured.slice(0, 10)}-${f.captured.slice(11, 13)}${f.captured.slice(14, 16)}-${f.id}.jpg`;

/** The frames that go in; throws when one waits for its render. */
export function pickedFor(frames: FrameOut[]): FrameOut[] {
  const picked = frames.filter((f) => f.flag === 1).sort((a, b) => a.captured.localeCompare(b.captured) || a.id - b.id);
  if (!picked.length) throw new Error("no picked frames in the selection");
  const late = picked.filter((f) => f.edit_state === "pending").map((f) => `#${f.id}`);
  if (late.length) throw new Error(`edits wait for \`zerno site apply\`: ${late.join(", ")}`);
  return picked;
}

/**
 * What only a person knows of an album: its words, its chapters and its scenes, each named by
 * the photo it begins with. ~/.local/state/zerno/moments/<album>.json, never in the repository.
 */
export interface Story {
  title?: string;
  lead?: string;
  template?: string;
  cover?: number;
  chapters?: { from: number; name: string; photo?: number }[];
  scenes?: { from: number; title: string }[];
  /** the picture messengers show under the link, seen WITHOUT the password together with the title and the lead: a photo and where its cut begins, 0 the top .. 1 the bottom */
  card?: { photo: number; from?: number };
}

export const storyPath = (slug: string): string => join(process.env.ZERNO_STATE || join(process.env.XDG_STATE_HOME || join(homedir(), ".local/state"), "zerno"), "moments", `${slug}.json`);

export type Sized = { id: number; captured: string; place: string; w: number; h: number; v?: number | string };
const GAP = 45 * 60_000;

/** Without a story: a chapter for every run of days in one place, a scene after every pause of 45 minutes. */
export function albumOf(title: string, frames: Sized[], zips: Album["zips"], story: Story = {}): Album {
  const photoOf = (f: Sized): Photo => ({ file: nameOf(f), w: f.w, h: f.h, taken: f.captured.slice(0, 19), ...(f.v !== undefined && { v: f.v }) });
  const byId = (id: number | undefined, what: string): Photo | undefined => {
    if (id === undefined) return undefined;
    const f = frames.find((x) => x.id === id);
    if (!f) throw new Error(`#${id}, ${what}, is not in the album`);
    return photoOf(f);
  };
  const order = new Map(frames.map((f, i) => [f.id, i]));
  const at = <T extends { from: number }>(list: T[] | undefined, what: string) =>
    list && new Map(list.map((x) => {
      if (!order.has(x.from)) throw new Error(`#${x.from}, where ${what} begins, is not in the album`);
      return [x.from, x] as const;
    }));
  const chapterAt = at(story.chapters, "a chapter"), sceneAt = at(story.scenes, "a scene");
  const chapters: Album["chapters"] = [];
  let before: Sized | undefined, place = "";
  for (const f of frames) {
    const date = f.captured.slice(0, 10), here = placeOf(f.place), c = chapterAt?.get(f.id);
    if (!before || c || (!chapterAt && here && here !== place)) chapters.push({ name: c?.name ?? here, ...(c?.photo !== undefined && { photo: byId(c.photo, `the photo of ${c.name}`)! }), days: [] });
    // a frame whose place is not sure stays with its day
    if (here) place = here;
    const days = chapters.at(-1)!.days;
    const newDay = days.at(-1)?.date !== date;
    if (newDay) days.push({ date, scenes: [] });
    const scenes = days.at(-1)!.scenes, s = sceneAt?.get(f.id);
    const pause = !sceneAt && !!before && Date.parse(`${f.captured.slice(0, 19)}Z`) - Date.parse(`${before.captured.slice(0, 19)}Z`) > GAP;
    if (newDay || s || pause) scenes.push({ title: s?.title ?? "", photos: [] });
    scenes.at(-1)!.photos.push(photoOf(f));
    before = f;
  }
  const cover = byId(story.cover, "the cover");
  return { title, ...(story.lead && { lead: story.lead }), ...(story.template && { template: story.template }), ...(cover && { cover }), chapters, zips };
}

export const momentsDir = (slug: string): string => join(process.env.ZERNO_MOMENTS_CACHE || join(homedir(), ".cache/zerno/moments"), slug);

/** A full-size render `site apply` left for the album, named by the frame and its edit_rev: the album takes it instead of a render of its own. */
export const readyPath = (slug: string, id: number, rev: number | "new"): string => join(momentsDir(slug), "ready", `${id}-${rev}.jpg`);

/**
 * One build and upload of an album at a time: two of them move the same files (2026-12-24).
 * Returns the release; a lock whose process is gone is taken over.
 */
export function lockAlbum(slug: string): () => void {
  const dir = momentsDir(slug), file = join(dir, "push.lock");
  mkdirSync(dir, { recursive: true });
  for (let i = 0; ; i++) {
    try {
      writeFileSync(file, String(process.pid), { flag: "wx" });
      return () => rmSync(file, { force: true });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      const pid = Number(readFileSync(file, "utf8"));
      if (i > 0 || alive(pid)) throw new Error(`album ${slug} is already on its way out (process ${pid}): wait for it`);
      rmSync(file, { force: true });
    }
  }
}

function alive(pid: number): boolean {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

export interface MomentsDeps {
  omaraw: () => Omaraw;
  /** edit_rev and path of each frame in the real catalog */
  catalog: (ids: number[]) => Map<number, { rev: number; path: string }>;
  exiftool: string;
  out: (line: string) => void;
}

/** Export what is new or edited since, drop what is no longer picked, make the copies and the archives. */
export async function buildAlbum(slug: string, title: string, frames: FrameOut[], deps: MomentsDeps, story: Story = {}): Promise<{ dir: string; album: Album }> {
  const dir = momentsDir(slug);
  // a story that names a photo not picked stops here, before the long part
  albumOf(title, frames, {}, story);
  for (const d of ["full", "m", "s"]) mkdirSync(join(dir, d), { recursive: true });
  const revs = join(dir, "revs.json");
  const had: Record<string, number> = existsSync(revs) ? JSON.parse(readFileSync(revs, "utf8")) : {};
  const cat = deps.catalog(frames.map((f) => f.id));
  const names = new Set(frames.map(nameOf));
  for (const d of ["full", "m", "s"]) for (const f of readdirSync(join(dir, d))) if (!names.has(f)) rmSync(join(dir, d, f));
  const todo = frames.filter((f) => had[f.id] !== cat.get(f.id)!.rev || ["full", "m", "s"].some((d) => !existsSync(join(dir, d, nameOf(f)))));
  deps.out(`${slug}: ${frames.length} photos, ${todo.length} to export`);
  const ready = (f: FrameOut) => readyPath(slug, f.id, cat.get(f.id)!.rev);
  let done = 0;
  const finish = async (f: FrameOut, tmp: string) => {
    // the day and the hour stay, for the relatives' phones to sort by; the serial number and the rest go
    await run(deps.exiftool, ["-q", "-q", "-overwrite_original", "-all=", "-tagsFromFile", cat.get(f.id)!.path, "-DateTimeOriginal", "-CreateDate", "-OffsetTimeOriginal", "--icc_profile:all", "-tagsFromFile", "@", "-icc_profile", tmp]);
    await Promise.all(COPIES.map(([d, edge, q]) => run("magick", [tmp, "-resize", `${edge}x${edge}>`, "-sampling-factor", "4:2:0", "-interlace", "Plane", "-quality", String(q), join(dir, d, nameOf(f))])));
    renameSync(tmp, join(dir, "full", nameOf(f)));
    had[f.id] = cat.get(f.id)!.rev;
    writeFileSync(revs, JSON.stringify(had));
    if (++done % 10 === 0 || done === todo.length) deps.out(`  ${done} of ${todo.length}`);
  };
  // the renders that are there, four at a time; then OmaRAW, one at a time
  const there = todo.filter((f) => existsSync(ready(f))), rest = todo.filter((f) => !there.includes(f));
  await Promise.all([0, 1, 2, 3].map(async () => { for (let f; (f = there.shift()); ) await finish(f, ready(f)); }));
  const o = rest.length ? deps.omaraw() : null;
  for (const f of rest) {
    const tmp = join(dir, `${f.id}.tmp.jpg`);
    rmSync(tmp, { force: true });
    o!.apply({ photo: f.id, ops: [{ op: "engine.exportJpeg", args: [tmp, 0, 93] }] });
    if (!existsSync(tmp)) throw new Error(`#${f.id}: OmaRAW wrote no JPEG`);
    await finish(f, tmp);
  }
  // JPEG do not shrink: the archives only store them
  const zip = async (name: string, from: string) => {
    const file = join(dir, `${name}.zip`);
    rmSync(file, { force: true });
    await run("zip", ["-0", "-q", "-X", file, ...[...names].sort()], { cwd: join(dir, from), maxBuffer: 16 << 20 });
    return statSync(file).size;
  };
  const [full, screen] = await Promise.all([zip("full", "full"), zip("screen", "m")]);
  const sized = frames.map((f) => {
    const [w, h] = execFileSync("magick", ["identify", "-ping", "-format", "%w %h", join(dir, "s", nameOf(f))], { encoding: "utf8" }).split(" ").map(Number);
    return { ...f, w, h, v: cat.get(f.id)!.rev };
  });
  const album = albumOf(title, sized, { full, screen }, story);
  const shown = story.card && frames.find((f) => f.id === story.card!.photo);
  if (story.card && !shown) throw new Error(`#${story.card.photo}, the card, is not in the album`);
  if (shown) album.card = await makeCard(dir, join(dir, "m", nameOf(shown)), story.card!.from);
  writeFileSync(join(dir, "album.json"), JSON.stringify(album));
  return { dir, album };
}

/** card.jpg: 1200 by 630 out of one photo, the mark in the corner. Returns what changes with it. */
export async function makeCard(dir: string, photo: string, from = 0.5): Promise<string> {
  const mark = join(dirname(fileURLToPath(import.meta.url)), "../../moments/public/mark.svg"), out = join(dir, "card.jpg");
  const [w, h] = execFileSync("magick", ["identify", "-ping", "-format", "%w %h", photo], { encoding: "utf8" }).split(" ").map(Number);
  const cw = Math.min(w, Math.round((h * 1200) / 630)), ch = Math.min(h, Math.round((w * 630) / 1200));
  await run("magick", [photo, "-crop", `${cw}x${ch}+${Math.round((w - cw) / 2)}+${Math.round((h - ch) * from)}`, "+repage", "-resize", "1200x630!",
    "(", "-size", "1200x240", "gradient:transparent-#000000b0", ")", "-gravity", "south", "-composite",
    "(", "-background", "none", mark, "-resize", "104x104", ")", "-gravity", "southwest", "-geometry", "+28+24", "-composite",
    "-strip", "-sampling-factor", "4:2:0", "-interlace", "Plane", "-quality", "86", out]);
  return createHash("sha256").update(readFileSync(out)).digest("hex").slice(0, 10);
}

// The passwords in clear stay on einstein, mode 600; fermi has only their hashes.
export const passwordsPath = (): string => process.env.ZERNO_MOMENTS_PASSWORDS || join(homedir(), ".config/zerno/moments.json");

export function readPasswords(): Record<string, string> {
  return existsSync(passwordsPath()) ? JSON.parse(readFileSync(passwordsPath(), "utf8")) : {};
}

export async function setPassword(slug: string, password: string): Promise<Auth> {
  if (password.trim().length < 10) throw new Error("the password is 10 characters or more: the page is open to the whole internet");
  writeFileSync(passwordsPath(), JSON.stringify({ ...readPasswords(), [slug]: password.trim() }, null, 1), { mode: 0o600 });
  chmodSync(passwordsPath(), 0o600);
  return makeAuth(password);
}
