// A family album for moments.x9b.dev: the picked frames of a selection as full-size JPEG
// from OmaRAW, two smaller copies for the page, two archives, one password. The files
// are made in ~/.cache/zerno/moments/<slug> and copied to fermi over ssh; the public
// server only reads them. RAF never leave einstein.

import { execFile, execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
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

export function albumOf(title: string, frames: { id: number; captured: string; place: string; w: number; h: number }[], zips: Album["zips"]): Album {
  const days: Album["days"] = [];
  for (const f of frames) {
    const date = f.captured.slice(0, 10), place = placeOf(f.place), last = days.at(-1);
    const photo: Photo = { file: nameOf(f), w: f.w, h: f.h, taken: f.captured.slice(0, 19) };
    // a frame whose place is not sure stays with its day
    if (last && last.date === date && (last.place === place || !place)) last.photos.push(photo);
    else days.push({ date, place, photos: [photo] });
  }
  return { title, days, zips };
}

export const momentsDir = (slug: string): string => join(process.env.ZERNO_MOMENTS_CACHE || join(homedir(), ".cache/zerno/moments"), slug);

export interface MomentsDeps {
  omaraw: () => Omaraw;
  /** edit_rev and path of each frame in the real catalog */
  catalog: (ids: number[]) => Map<number, { rev: number; path: string }>;
  exiftool: string;
  out: (line: string) => void;
}

/** Export what is new or edited since, drop what is no longer picked, make the copies and the archives. */
export async function buildAlbum(slug: string, title: string, frames: FrameOut[], deps: MomentsDeps): Promise<{ dir: string; album: Album }> {
  const dir = momentsDir(slug);
  for (const d of ["full", "m", "s"]) mkdirSync(join(dir, d), { recursive: true });
  const revs = join(dir, "revs.json");
  const had: Record<string, number> = existsSync(revs) ? JSON.parse(readFileSync(revs, "utf8")) : {};
  const cat = deps.catalog(frames.map((f) => f.id));
  const names = new Set(frames.map(nameOf));
  for (const d of ["full", "m", "s"]) for (const f of readdirSync(join(dir, d))) if (!names.has(f)) rmSync(join(dir, d, f));
  const todo = frames.filter((f) => had[f.id] !== cat.get(f.id)!.rev || ["full", "m", "s"].some((d) => !existsSync(join(dir, d, nameOf(f)))));
  deps.out(`${slug}: ${frames.length} photos, ${todo.length} to export`);
  const o = todo.length ? deps.omaraw() : null;
  for (const [i, f] of todo.entries()) {
    const file = join(dir, "full", nameOf(f)), tmp = join(dir, `${f.id}.tmp.jpg`);
    rmSync(tmp, { force: true });
    o!.apply({ photo: f.id, ops: [{ op: "engine.exportJpeg", args: [tmp, 0, 93] }] });
    if (!existsSync(tmp)) throw new Error(`#${f.id}: OmaRAW wrote no JPEG`);
    // the day and the hour stay, for the relatives' phones to sort by; the serial number and the rest go
    execFileSync(deps.exiftool, ["-q", "-q", "-overwrite_original", "-all=", "-tagsFromFile", cat.get(f.id)!.path, "-DateTimeOriginal", "-CreateDate", "-OffsetTimeOriginal", "--icc_profile:all", "-tagsFromFile", "@", "-icc_profile", tmp]);
    await Promise.all(COPIES.map(([d, edge, q]) => run("magick", [tmp, "-resize", `${edge}x${edge}>`, "-sampling-factor", "4:2:0", "-interlace", "Plane", "-quality", String(q), join(dir, d, nameOf(f))])));
    renameSync(tmp, file);
    had[f.id] = cat.get(f.id)!.rev;
    writeFileSync(revs, JSON.stringify(had));
    if ((i + 1) % 10 === 0 || i + 1 === todo.length) deps.out(`  ${i + 1} of ${todo.length}`);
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
    return { ...f, w, h };
  });
  const album = albumOf(title, sized, { full, screen });
  writeFileSync(join(dir, "album.json"), JSON.stringify(album));
  return { dir, album };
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
