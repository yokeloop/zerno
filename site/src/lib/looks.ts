// Filters: film tables the page can draw (site/public/looks, made by
// `node site/scripts/looks.ts` from OmaRAW's creative profiles) and looks only the
// agent's render shows (OmaRAW's own looks and presets). The key is what the edit keeps.
import type { Lut } from "./gl/engine";

export interface LookInfo {
  key: string;
  name: string;
  group: string;
  /** the film table drawn here; absent when only the agent's render shows the look */
  file?: string;
  size?: number;
  note?: string;
}

/** the content of the list, from vite.config.ts: a new list is a new address */
declare const __LOOKS__: string;

let index: Promise<LookInfo[]> | null = null;
export function looks(): Promise<LookInfo[]> {
  index ??= fetch(`/looks/index.json?v=${__LOOKS__}`)
    .then((r) => (r.ok ? r.json() : []))
    .catch(() => []);
  return index;
}

const cache = new Map<string, Promise<Lut | null>>();
export function loadLut(key: string): Promise<Lut | null> {
  if (!cache.has(key))
    cache.set(
      key,
      looks().then(async (all) => {
        const l = all.find((x) => x.key === key);
        if (!l?.file || !l.size) return null;
        const img = new Image();
        img.src = `/looks/${l.file}?v=${__LOOKS__}`;
        await img.decode();
        return { size: l.size, image: img };
      }),
    );
  return cache.get(key)!;
}

export const hasPreview = (l: LookInfo | undefined): boolean => !!l?.file;
