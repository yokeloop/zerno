// The photos of the open page for Pinterest, a few a day: Pinterest reads one RSS feed per board
// (helios-m42.x9b.dev/pins/<board>.xml) and makes the pins itself. Which series go to which board
// and the pace are in ~/.local/state/zerno/pins.json; `zerno open push` gives every photo its day
// there, and the server shows a photo in the feed from that day on. What is already out keeps its day.

import { homedir } from "node:os";
import { join } from "node:path";
import type { OpenAlbum } from "./open.ts";

export interface PinPlan {
  /** the first day, in Asia/Bangkok */
  start: string;
  /** photos a day over all boards: each step for so many days, the last one for good */
  pace: { days?: number; perDay: number }[];
  /** `about` says what the photos of the board are, for the search: "Night street photography" */
  boards: { slug: string; title: string; about: string; series: string[] }[];
  /** photos kept out of Pinterest, by "<series>/<photo>": what its rules frown on, what waits for a word */
  skip?: string[];
  /** the day of every photo that is out, by "<series>/<photo>" */
  out?: Record<string, string>;
}
export interface Pin { key: string; slug: string; photo: string; file: string; title: string; text: string; day: string }
export interface PinBoard { slug: string; title: string; items: Pin[] }

/** What is seen on a photo, by "<series>/<photo>": written by the vision model of the pool, for the pins and for the alt text of Threads. */
export interface PhotoWords { title: string; alt: string; keywords?: string[] }
export const photoWordsPath = (): string => join(process.env.ZERNO_STATE || join(process.env.XDG_STATE_HOME || join(homedir(), ".local/state"), "zerno"), "photo-words.json");

/** Where a photo was taken, out of the place keywords of the catalog: the town and the country. */
const TOWNS: [string, string][] = [["Пхукет", "Phuket, Thailand"], ["Бангкок", "Bangkok, Thailand"], ["Чиангмай", "Chiang Mai, Thailand"], ["Mae Rim", "Chiang Mai, Thailand"], ["Pong Yaeng", "Chiang Mai, Thailand"], ["Mae Dad Noi", "Chiang Mai, Thailand"], ["Вьентьян", "Vientiane, Laos"], ["Бали", "Bali, Indonesia"]];
export const townOf = (keywords: string[]): string | undefined => TOWNS.find(([k]) => keywords.includes(k))?.[1];

export const pinPlanPath = (): string => join(process.env.ZERNO_STATE || join(process.env.XDG_STATE_HOME || join(homedir(), ".local/state"), "zerno"), "pins.json");

/** The name of a photo that outlives its render: "3174-ab12.jpg" is 3174, "01-03-2735.jpg" of a post folder keeps its stem. */
export const photoKey = (file: string): string => file.match(/^(\d+)-[0-9a-f]{6,}\.jpg$/)?.[1] ?? file.replace(/\.jpg$/, "");
export const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Lists laid into one another evenly: each begins at once and lasts to the end. */
export function spread<T>(lists: T[][]): T[] {
  return lists.flatMap((l, k) => l.map((x, i) => ({ x, at: i / l.length, k }))).sort((a, b) => a.at - b.at || a.k - b.k).map((o) => o.x);
}

function paceOn(plan: PinPlan, day: string): number {
  let left = Math.round((Date.parse(day) - Date.parse(plan.start)) / 86_400_000);
  for (const p of plan.pace) {
    if (p.days === undefined || left < p.days) return p.perDay;
    left -= p.days;
  }
  return plan.pace.at(-1)!.perDay;
}

const sentence = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Every photo with its board and its day; a photo that is out keeps the day it came out. */
export function planPins(plan: PinPlan, albums: Map<string, OpenAlbum>, words: Map<string, PhotoWords>, towns: Map<string, string>, today: string): { boards: PinBoard[]; out: Record<string, string> } {
  const pins = new Map<string, Pin[]>();
  for (const b of plan.boards)
    pins.set(b.slug, spread(b.series.map((slug) => {
      const a = albums.get(slug);
      if (!a) throw new Error(`pins: the board ${b.slug} names ${slug}, and no such series is open`);
      let at = 0;
      const chapter = a.chapters.flatMap((c) => Array.from({ length: c.count }, () => c.name));
      return a.photos.flatMap((p) => {
        const name = chapter[at++], photo = photoKey(p.file), key = `${slug}/${photo}`;
        // a strip of a wide frame says nothing in a column of tall pins
        if (p.w / p.h > 1.9 || plan.skip?.includes(key)) return [];
        // the public reads English only: a description with a Russian or a Thai word in it is not used
        const said = words.get(key), w = said && !/[^\u0000-\u024f\u2010-\u2026]/.test(said.title + said.alt) ? said : undefined, town = towns.get(key);
        // a pin shows the first words only: what is seen, then where
        const title = `${sentence(w?.title ?? (name ? `${a.title}: ${name}` : a.title))}${town ? `, ${town.split(",")[0]}` : ""}`.slice(0, 100);
        const text = `${w ? `${w.alt} ` : ""}${b.about}${town ? ` in ${town}` : ""} by Ivan Hilkov, from the series ${a.title}.`;
        return [{ key, slug, photo, file: p.file, title, text, day: "" }];
      });
    })));
  const out: Record<string, string> = {}, onDay = new Map<string, number>();
  const wait: Pin[][] = [];
  for (const list of pins.values()) {
    for (const p of list) {
      const day = plan.out?.[p.key];
      if (day && day <= today) { p.day = out[p.key] = day; onDay.set(day, (onDay.get(day) ?? 0) + 1); }
    }
    wait.push(list.filter((p) => !p.day));
  }
  let day = today > plan.start ? today : plan.start;
  for (const p of spread(wait)) {
    while ((onDay.get(day) ?? 0) >= paceOn(plan, day)) day = addDays(day, 1);
    p.day = day;
    onDay.set(day, (onDay.get(day) ?? 0) + 1);
    out[p.key] = day;
  }
  return { boards: plan.boards.map((b) => ({ slug: b.slug, title: b.title, items: pins.get(b.slug)!.sort((x, y) => x.day.localeCompare(y.day)) })), out };
}
