// The larger moves of the editor. Only transform, opacity and a clip change, on the elements that
// are there already: nothing is laid out or developed again while they run.
import { motion } from "./motion";

export const EASE = "cubic-bezier(.2, .7, .2, 1)";
export interface Rect { x: number; y: number; w: number; h: number }

/** The largest rectangle of a proportion inside a box, centred, in the page's pixels. */
export function fitted(box: DOMRect, q: number): Rect {
  const w = Math.min(box.width, box.height * q), h = w / q;
  return { x: box.left + (box.width - w) / 2, y: box.top + (box.height - h) / 2, w, h };
}

/** The transform that lays rectangle `b` of an element over rectangle `a`; the origin is the element's corner. */
export function over(box: DOMRect, b: Rect, a: Rect): string {
  const s = Math.max(a.w / b.w, a.h / b.h);
  const bx = b.x + b.w / 2 - box.left, by = b.y + b.h / 2 - box.top;
  return `translate3d(${a.x + a.w / 2 - box.left - bx * s}px, ${a.y + a.h / 2 - box.top - by * s}px, 0) scale(${s})`;
}

/** Between a tile of the grid and the photo in the editor: `out` goes back into the tile. */
export function flight(track: HTMLElement, photo: Rect, tile: DOMRect, ms: number, out: boolean): Animation {
  const box = track.getBoundingClientRect();
  const s = Math.max(tile.width / photo.w, tile.height / photo.h);
  // the tile may show less of the photo than the editor does
  const cx = photo.x - box.left + (photo.w - tile.width / s) / 2, cy = photo.y - box.top + (photo.h - tile.height / s) / 2;
  const small = { transform: over(box, photo, { x: tile.left, y: tile.top, w: tile.width, h: tile.height }), clipPath: `inset(${cy}px ${cx}px)` };
  const full = { transform: "none", clipPath: `inset(${photo.y - box.top}px ${photo.x - box.left}px)` };
  track.style.transformOrigin = "0 0";
  return track.animate(out ? [full, small] : [small, full], { duration: motion(ms), easing: EASE, fill: out ? "forwards" : "none" });
}
