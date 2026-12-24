import type { Album, Photo } from "../../src/moments/server.ts";

export type { Album };
/** A photo with what the viewer says about it. */
export interface Shot extends Photo {
  n: number;
  date: string;
  time: string;
  title: string;
  /** the first and the last number of its scene */
  from: number;
  to: number;
}

export const here = location.pathname.replace(/\/$/, "");
export const src = (size: "s" | "m" | "full", p: Photo) => `${here}/${size}/${p.file}${p.v ? `?${p.v}` : ""}`;

const say = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00:00Z`).toLocaleDateString("ru-RU", { ...o, timeZone: "UTC" });
export const day = (d: string) => say(d, { day: "numeric", month: "long" });
export const weekday = (d: string) => say(d, { weekday: "long" });
export const short = (d: string) => say(d, { day: "numeric", month: "short" }).replace(".", "").replace("нояб", "ноя");
/** "22 октября — 1 ноября", "2–7 ноября", "5 декабря" */
export const span = (a: string, b: string) => (a === b ? day(a) : a.slice(0, 7) === b.slice(0, 7) ? `${Number(a.slice(8))}–${day(b)}` : `${day(a)} — ${day(b)}`);
export const size = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1).replace(".", ",")} ГБ` : `${Math.max(1, Math.round(b / 1e6))} МБ`);
export const plural = (n: number) => `${n}\u00a0${n % 10 === 1 && n % 100 !== 11 ? "фотография" : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? "фотографии" : "фотографий"}`;

/**
 * Photos in rows of one height, none of them cut and none out of order. The proportions
 * of a row add up to its target; the targets take turns, so a row of one or two large
 * photos is followed by a row of small ones. The split with the least distance wins.
 */
export function rows<T extends { w: number; h: number }>(photos: T[], targets: number[]): T[][] {
  const q = photos.map((p) => p.w / p.h), n = q.length, k = targets.length;
  // best[i][t]: the cost of the photos from i on when the next row aims at target t
  const best: { cost: number; next: number }[][] = Array.from({ length: n + 1 }, () => Array.from({ length: k }, () => ({ cost: 0, next: n })));
  for (let i = n - 1; i >= 0; i--)
    for (let t = 0; t < k; t++) {
      let sum = 0, win = { cost: Infinity, next: i + 1 };
      for (let j = i + 1; j <= n && j - i <= 6; j++) {
        sum += q[j - 1];
        const off = Math.log(sum / targets[t]), cost = off * off + best[j][(t + 1) % k].cost;
        if (cost < win.cost) win = { cost, next: j };
      }
      best[i][t] = win;
    }
  const out: T[][] = [];
  for (let i = 0, t = 0; i < n; t = (t + 1) % k) {
    const { next } = best[i][t];
    out.push(photos.slice(i, next));
    i = next;
  }
  return out;
}
