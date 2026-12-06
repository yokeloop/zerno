// The known recipes: a Fuji film simulation and the settings the camera stores
// with it in every RAF, read by exiftool, and the start values measured for it —
// the Develop values that make an unedited frame open the way the camera
// rendered it. A frame whose tags match no row gets no values; its recipe is
// named by describe() so the agent can measure it.

export const EXIF_TAGS = [
  "Model",
  "FilmMode",
  "Saturation",
  "ColorChromeEffect",
  "ColorChromeFXBlue",
  "WhiteBalanceFineTune",
  "AutoDynamicRange",
  "DRangePriority",
  "DRangePriorityAuto",
  "CropMode",
];

/** One object of `exiftool -j`. */
export type Tags = Record<string, string | undefined>;

export type Value = [op: string, field: string, value: number];

export interface Recipe {
  name: string;
  /** Every field must equal its value; `null` means the tag must be absent. */
  tags: Record<string, string | null>;
  values: Value[];
}

export const MODEL = "X100VI";

export const RECIPES: Recipe[] = [
  {
    name: "Classic Chrome",
    tags: {
      FilmMode: "Classic Chrome",
      ColorChromeEffect: "Strong",
      ColorChromeFXBlue: "Weak",
      WhiteBalanceFineTune: "Red +0, Blue +40",
      DRangePriority: null,
    },
    values: [
      ["exposure", "compensate_exposure_bias", 0],
      ["sigmoid", "middle_grey_contrast", 1.8],
      ["colorbalancergb", "chroma_global", -0.22],
    ],
  },
  {
    name: "Classic Negative, D-Range Priority Strong",
    tags: {
      FilmMode: "Classic Negative",
      Saturation: "+2 (high)",
      DRangePriority: "Fixed",
      DRangePriorityAuto: "Strong",
    },
    values: [
      ["exposure", "compensate_exposure_bias", 0],
      ["exposure", "exposure", 3.0],
      ["sigmoid", "middle_grey_contrast", 1.3],
      ["colorbalancergb", "chroma_global", 0.25],
    ],
  },
];

export function matchRecipe(tags: Tags): Recipe | null {
  if (tags.Model !== MODEL) return null;
  return RECIPES.find((r) => Object.entries(r.tags).every(([k, v]) => (v === null ? tags[k] === undefined : tags[k] === v))) ?? null;
}

export function describe(tags: Tags): string {
  const parts = [tags.FilmMode ?? "unknown film simulation", `Color Chrome ${tags.ColorChromeEffect ?? "unknown"}`];
  if (tags.DRangePriority !== undefined) parts.push(`D-Range Priority ${tags.DRangePriorityAuto ?? tags.DRangePriority}`);
  else parts.push(`DR ${tags.AutoDynamicRange ?? "unknown"}`);
  return parts.join(", ");
}
