// Presets: whole recipes (filter and sliders) the photographer applies in one tap, and
// the temporary one: settings copied from a frame to paste on the next. A preset leaves
// the geometry alone. Film recipes are Fuji X Weekly's camera settings read as the
// editor's sliders (recipes.ts says how); the photographer's own looks are OmaRAW presets
// that only the render from the RAF shows.
import type { Edit } from "../../../src/site/edit";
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
export const PRESETS: Preset[] = RECIPES;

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
