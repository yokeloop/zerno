// The copy of a frame unpacked away from the main thread: an <img> handed to WebGL is decoded
// right there and holds the page for a tenth of a second on a phone. The last few stay unpacked,
// for the neighbours and the way back.
import type { Frame } from "./types";

const kept = new Map<string, Promise<ImageBitmap>>();
const KEEP = 4;

export function unpacked(f: Pick<Frame, "id" | "v">): Promise<ImageBitmap> {
  const url = `/img/${f.id}-m.jpg?v=${f.v}`;
  const had = kept.get(url);
  if (had) {
    kept.delete(url);
    kept.set(url, had);
    return had;
  }
  const p = fetch(url).then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.blob();
  }).then((b) => createImageBitmap(b));
  kept.set(url, p);
  p.catch(() => kept.delete(url));
  // dropped, not closed: someone may still be drawing it
  for (const k of [...kept.keys()].slice(0, Math.max(0, kept.size - KEEP))) kept.delete(k);
  return p;
}
