// Film recipes from Fuji X Weekly (fujixweekly.com, read 2026-12-21), the camera's
// settings read as the editor's controls. The film simulation is the matching film
// table; white balance is set in Kelvin over the frame's own; the camera's tone and
// colour steps become slider values with the factors below. A recipe is a starting
// point: the render from the RAF is the judge.
import type { Edit } from "../../../src/site/edit";
import type { Preset } from "./presets.svelte";

interface Recipe {
  name: string;
  url: string;
  film: string | null;
  /** Kelvin, null for auto white balance */
  wb: number | null;
  red: number;
  blue: number;
  highlight: number;
  shadow: number;
  color: number | null;
  clarity: number;
  grain: "off" | "weak small" | "strong small" | "weak large" | "strong large";
  dr: 100 | 200 | 400;
  bw?: boolean;
  /** the film has no backing: a red glow around lights, which no camera setting gives */
  halation?: number;
  note: string;
}

const GRAIN = { off: 0, "weak small": 18, "strong small": 30, "weak large": 28, "strong large": 45 };

/** The camera's settings as the editor's controls. `wb` is laid over the frame's start when the preset is applied. */
function fuji(r: Recipe): Preset & { wb: number | null } {
  const edit: Partial<Edit> = {
    // one step of Fuji's white balance shift is about 60 K warm-cool and 2 tint units green-magenta
    temp: (r.red - r.blue) * 60,
    tint: (r.red + r.blue) * 2,
    highlights: r.highlight * 18 - (r.dr === 400 ? 20 : r.dr === 200 ? 10 : 0),
    whites: r.highlight * 8,
    shadows: -r.shadow * 18,
    blacks: -r.shadow * 8,
    saturation: r.bw ? -100 : (r.color ?? 0) * 10,
    clarity: r.clarity * 8,
    grain: GRAIN[r.grain],
    ...(r.halation ? { halation: r.halation } : {}),
    look: r.film ? { key: `fuji:${r.film}`, amount: 100 } : null,
  };
  return { name: r.name, group: "X Weekly", note: r.note, edit, wb: r.wb };
}

export const RECIPES: (Preset & { wb: number | null })[] = [
  { name: "CineStill 400D v1", url: "https://fujixweekly.com/2023/01/17/cinestill-400d-v1-a-fujifilm-x-trans-iv-v-film-simulation-recipe/", film: "astia", wb: 6300, red: -6, blue: -3, highlight: 3, shadow: 1, color: 2, clarity: -4, grain: "strong small", dr: 200, halation: 25, note: "contrasty daylight cine negative, leans green-yellow; for sun" },
  { name: "CineStill 400D v2", url: "https://fujixweekly.com/2023/01/17/cinestill-400d-v2-a-fujifilm-x-trans-iv-v-film-simulation-recipe/", film: "astia", wb: 6300, red: -2, blue: 4, highlight: -2, shadow: 0, color: 2, clarity: -4, grain: "strong small", dr: 200, halation: 25, note: "softer, red-purple cine negative; golden hour, shade" },
  { name: "CineStill 800T", url: "https://fujixweekly.com/2024/04/16/cinestill-800t-fujifilm-x-trans-v-film-simulation-recipe/", film: "eterna", wb: 4100, red: -6, blue: -4, highlight: 0, shadow: 2, color: 4, clarity: -5, grain: "strong large", dr: 400, halation: 55, note: "cool teal tungsten film for night and street light" },
  { name: "Kodak Portra 400 v2", url: "https://fujixweekly.com/2022/12/16/kodak-portra-400-v2-fujifilm-x-t5-x-trans-v-film-simulation-recipe/", film: "classic chrome", wb: 5200, red: 1, blue: -6, highlight: 0, shadow: -2, color: 2, clarity: -2, grain: "strong small", dr: 400, note: "warm, soft Portra for daylight and golden hour" },
  { name: "Reggie's Portra", url: "https://fujixweekly.com/2022/06/11/fujifilm-x-trans-iv-film-simulation-recipe-reggies-portra/", film: "classic chrome", wb: null, red: 2, blue: -4, highlight: -1, shadow: -1, color: 2, clarity: 0, grain: "weak small", dr: 200, note: "warm, saturated everyday Portra" },
  { name: "Kodachrome 64", url: "https://fujixweekly.com/2022/11/28/kodachrome-64-fujifilm-x-t5-x-trans-v-film-simulation-recipe/", film: "classic chrome", wb: 5500, red: 2, blue: -5, highlight: 0, shadow: 0.5, color: 2, clarity: 3, grain: "weak small", dr: 200, note: "contrasty, crisp, warm slide film" },
  { name: "Kodak Gold 200", url: "https://fujixweekly.com/2023/10/24/kodak-gold-200-fujifilm-x-t5-x-trans-v-film-simulation-recipe/", film: "classic chrome", wb: 5500, red: 4, blue: -5, highlight: -1.5, shadow: 0.5, color: 3, clarity: -2, grain: "strong small", dr: 400, note: "warm golden consumer negative for sun" },
  { name: "Fujicolor Superia 800", url: "https://fujixweekly.com/2020/07/27/fujifilm-x100v-film-simulation-recipe-fujicolor-superia-800", film: "classic neg", wb: 5500, red: -1, blue: -3, highlight: -1, shadow: 1, color: -1, clarity: -4, grain: "strong large", dr: 400, note: "grainy, muted negative for overcast light" },
  { name: "Nostalgic Americana", url: "https://fujixweekly.com/2024/04/29/nostalgic-americana-fujifilm-x-t5-x-trans-v-film-simulation-recipe", film: "nostalgic neg", wb: 5800, red: -2, blue: -4, highlight: -1, shadow: -1.5, color: -2, clarity: -3, grain: "strong large", dr: 200, note: "faded 1960s–70s magazine colour" },
  { name: "Pacific Blues", url: "https://fujixweekly.com/2022/12/06/pacific-blues-fujifilm-x-t5-x-trans-v-film-simulation-recipe/", film: "classic neg", wb: 5800, red: 1, blue: -3, highlight: -2, shadow: 3, color: 4, clarity: -3, grain: "strong large", dr: 400, note: "deep blues, contrasty summer negative" },
  { name: "Ektachrome E100VS", url: "https://fujixweekly.com/2023/04/29/can-ai-make-a-fujifilm-recipe-kodak-ektachrome-e100vs-two-fujifilm-x-t5-x-trans-v-x-trans-iv-film-simulation-recipes/", film: "velvia", wb: 5150, red: 3, blue: -3, highlight: 1.5, shadow: 0.5, color: 1, clarity: 3, grain: "weak small", dr: 200, note: "vivid slide film" },
  { name: "Agfa Vista 100", url: "https://fujixweekly.com/2020/09/28/fujifilm-x100v-film-simulation-recipe-agfa-vista-100/", film: "classic neg", wb: 5600, red: -4, blue: -5, highlight: 1, shadow: -2, color: 2, clarity: 3, grain: "strong small", dr: 200, note: "restrained, slightly cool negative for landscapes" },
  { name: "Kodak Tri-X 400", url: "https://fujixweekly.com/2020/06/18/fujifilm-x100v-film-simulation-recipe-kodak-tri-x-400", film: null, wb: null, red: 0, blue: 0, highlight: 0, shadow: 3, color: null, clarity: 4, grain: "strong large", dr: 200, bw: true, note: "punchy, gritty black and white, deep blacks" },
  { name: "Ilford HP5 Plus 400", url: "https://fujixweekly.com/2022/03/23/fujifilm-x-trans-iv-film-simulation-recipe-ilford-hp5-plus-400/", film: null, wb: null, red: 0, blue: 0, highlight: -1, shadow: 1, color: null, clarity: 0, grain: "strong large", dr: 400, bw: true, note: "gentler black and white, rich midtones" },
].map((r) => fuji(r as Recipe));
