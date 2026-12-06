// The order of the frames and their split into posts of POST_SIZE.

import { POST_SIZE } from "./settings.ts";

/** By capture time, then by id. */
export function orderFrames<T extends { id: number; capturedIso: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => (a.capturedIso < b.capturedIso ? -1 : a.capturedIso > b.capturedIso ? 1 : a.id - b.id));
}

export function chunkFrames<T>(frames: T[], size = POST_SIZE): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < frames.length; i += size) out.push(frames.slice(i, i + size));
  return out;
}

/** `frameName(3, "DSCF0001.RAF")` is `03-dscf0001.jpg`. */
export function frameName(position: number, filename: string): string {
  return `${String(position).padStart(2, "0")}-${filename.replace(/\.[^.]*$/, "").toLowerCase()}.jpg`;
}
