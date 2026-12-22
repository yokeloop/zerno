// The final frame from the master, under Instagram's size, and the contact sheet of a post.

import { statSync } from "node:fs";
import type { SeriesDeps } from "./deps.ts";
import { FRAME, MAX_BYTES, QUALITY } from "./settings.ts";

/** The first quality from QUALITY.start down to QUALITY.floor whose file is at most MAX_BYTES. */
export function fitQuality(sizeAt: (quality: number) => number): number {
  for (let q = QUALITY.start; q >= QUALITY.floor; q -= QUALITY.step) if (sizeAt(q) <= MAX_BYTES) return q;
  throw new Error(`still over ${MAX_BYTES / 1_000_000} MB at quality ${QUALITY.floor}`);
}

/** Resizes and centre-trims the master to FRAME; returns the quality taken. */
export function exportFinal(deps: Pick<SeriesDeps, "exec">, master: string, out: string): number {
  const size = `${FRAME.width}x${FRAME.height}`;
  return fitQuality((q) => {
    deps.exec("magick", [master, "-resize", `${size}^`, "-gravity", "center", "-extent", size, "-quality", String(q), out]);
    return statSync(out).size;
  });
}

/** The arguments of cmdPreview in src/cli.ts. */
export function contactSheet(deps: SeriesDeps, frames: string[], out: string): void {
  deps.exec("montage", [...frames, "-tile", "5x", "-geometry", "360x360+6+6", "-background", "#1a1a1a", "-quality", "85", out]);
}
