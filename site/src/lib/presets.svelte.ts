// Presets: whole recipes (filter and sliders) the photographer applies in one tap, and
// the temporary one: settings copied from a frame to paste on the next. A preset leaves
// the geometry alone, and the exposure when it does not name one. The library is library.ts;
// what the photographer made in the selection at hand is styles() in src/site/edit.ts. X Weekly's are camera settings read as the
// editor's sliders (recipes.ts says how); the photographer's own looks are OmaRAW presets
// that only the render from the RAF shows.
import { normalize, NO_EDIT, type Edit } from "../../../src/site/edit";
import { LIBRARY } from "./library";
import { RECIPES } from "./recipes";

export interface Preset {
  name: string;
  group: string;
  note?: string;
  edit: Partial<Edit>;
  /** white balance in Kelvin, set over the frame's start when the preset is applied */
  wb?: number | null;
}

/** OmaRAW's presets (Спектр, Leica Tri-X, X100VI) are filters: Filters lists them from looks/index.json. */
export const PRESETS: Preset[] = [...LIBRARY, ...RECIPES];

/** The edit `e` with a preset over it, as the button applies it and its tile shows it. */
export function withPreset(e: Edit, p: Preset, startTemp?: number): Edit {
  const out = { ...normalize({ ...NO_EDIT, exposure: e.exposure, ...p.edit }), turn: e.turn, angle: e.angle, crop: e.crop };
  if (p.wb && startTemp) out.temp = Math.round(Math.min(4000, Math.max(-4000, p.wb - startTemp + (p.edit.temp ?? 0))) / 50) * 50;
  return out;
}

const KEY = "zerno-clipboard";
const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "null");
  } catch {
    return null;
  }
})();

/** Settings copied from one frame for the next; kept across reloads on this device. */
export const clipboard = $state<{ edit: Partial<Edit> | null; from: number | null }>(saved ?? { edit: null, from: null });
$effect.root(() => {
  $effect(() => {
    localStorage.setItem(KEY, JSON.stringify({ edit: clipboard.edit, from: clipboard.from }));
  });
});
