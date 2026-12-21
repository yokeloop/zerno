// How an edit looks in the browser. The browser only approximates: the real
// picture comes from the RAF when the agent carries the edit over, and the page
// shows that render once it is there.
import type { Edit, Frame } from "./types";

export const isPlain = (e: Edit | null): boolean =>
  !e || (e.turn === 0 && e.angle === 0 && e.crop === null && e.exposure === 0 && e.contrast === 0 && e.saturation === 0);

/** Size of the picture after the quarter turns. */
export const turned = (w: number, h: number, turn: number): [number, number] => (turn % 2 ? [h, w] : [w, h]);

/**
 * How much the levelled picture grows so that no empty corner shows, keeping its
 * proportions — what OmaRAW's ashift does with cropmode 2.
 */
export function cover(angle: number, w: number, h: number): number {
  const t = (Math.abs(angle) * Math.PI) / 180;
  return Math.cos(t) + Math.max(w / h, h / w) * Math.sin(t);
}

// matched by eye to OmaRAW renders of the same edit (2026-12-21); a fit on more frames can follow
export function filter(e: Edit | null): string {
  if (!e) return "none";
  const parts: string[] = [];
  if (e.exposure) parts.push(`brightness(${Math.pow(2, e.exposure * 0.45).toFixed(3)})`);
  if (e.contrast) parts.push(`contrast(${(1 + e.contrast / 260).toFixed(3)})`);
  if (e.saturation) parts.push(`saturate(${(1 + e.saturation / 160).toFixed(3)})`);
  return parts.length ? parts.join(" ") : "none";
}

/** Proportion (width / height) of what an edit leaves. */
export function aspect(f: Frame, e: Edit | null): number {
  const [W, H] = turned(f.w, f.h, e?.turn ?? 0);
  const c = e?.crop ?? { l: 0, t: 0, r: 1, b: 1 };
  return (W * (c.r - c.l)) / (H * (c.b - c.t));
}

/** Which copy to show: the render from the RAF when it matches the edit, else the camera copy with the edit drawn over it. */
export function source(f: Frame, size: "s" | "m"): { url: string; drawn: boolean } {
  if (f.rv && f.edit_state === "applied") return { url: `/img/${f.id}-${size === "s" ? "rs" : "r"}.jpg?v=${f.rv}`, drawn: false };
  return { url: `/img/${f.id}-${size}.jpg?v=${f.v}`, drawn: !isPlain(f.edit) };
}
