import type { Photo } from "../../../src/moments/server.ts";

/** A series on the home page: its words and the photos of its strip. */
export interface Row { slug: string; title: string; place: string; from: string; to: string; count: number; strip: Photo[] }
/** /open.json: the photographer and the open series, the newest first. */
export interface Home { name: string; about: string; instagram: string; wide?: { slug: string; photo: Photo }; series: Row[] }
/** /<slug>/album.json of an open series. */
export interface Open { title: string; lead: string; place: string; from: string; to: string; photos: Photo[] }

export const pic = (slug: string, size: "s" | "m", p: Photo) => `/${slug}/${size}/${p.file}${p.v ? `?${p.v}` : ""}`;
const say = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });
/** "4 November 2026", "October – December 2026" */
export function when(a: string, b: string): string {
  if (a === b) return say(a, { day: "numeric", month: "long", year: "numeric" });
  if (a.slice(0, 7) === b.slice(0, 7)) return say(a, { month: "long", year: "numeric" });
  return `${say(a, { month: "long", ...(a.slice(0, 4) !== b.slice(0, 4) && { year: "numeric" }) })} – ${say(b, { month: "long", year: "numeric" })}`;
}
/** From two times as wide as high: a frame of the cinema, it takes a row of its own. */
export const WIDE = 2;
