// What a frame's edit already carries, read from `inspect --photo <id> --full`
// (docs/omaraw-calls.md, sections 8 and 10), and the 4:5 rectangle a crop takes.

export type Field = "crop" | "horizon" | "grain" | "sharpen";
export type Own = Record<Field, boolean>;

const HORIZON_FIELDS = ["rotation", "lensshift_v", "lensshift_h"];

/** The row of `develop.params` with this module and field. */
export function param(inspect: any, op: string, field: string): { value: number; enabled: boolean } | undefined {
  const rows: any[] = Array.isArray(inspect?.develop?.params) ? inspect.develop.params : [];
  const row = rows.find((r) => r?.op === op && r?.field === field);
  if (!row || typeof row.value !== "number") return undefined;
  return { value: row.value, enabled: row.enabled === true };
}

/** The fields the frame already carries; a row switched off never counts, whatever its value. */
export function ownEdits(inspect: any): Own {
  const on = (op: string, field: string) => param(inspect, op, field)?.enabled === true;
  return {
    crop: inspect?.develop?.crop?.enabled === true,
    horizon: HORIZON_FIELDS.some((f) => {
      const p = param(inspect, "ashift", f);
      return p !== undefined && p.enabled && p.value !== 0;
    }),
    grain: on("grain", "strength"),
    sharpen: on("sharpen", "amount"),
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/**
 * The 4:5 rectangle in fractions of the upright frame: the largest one at `size` 1,
 * centred on `x`, `y` and moved inside the frame when the centre is near an edge.
 */
export function cropRect(origW: number, origH: number, x: number, y: number, size: number): { left: number; top: number; right: number; bottom: number } {
  const a = origW / origH;
  const width = (a > 0.8 ? 0.8 / a : 1) * size;
  const height = (a > 0.8 ? 1 : a / 0.8) * size;
  const left = clamp(x - width / 2, 0, 1 - width);
  const top = clamp(y - height / 2, 0, 1 - height);
  return { left, top, right: left + width, bottom: top + height };
}
