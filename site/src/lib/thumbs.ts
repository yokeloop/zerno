// The filter tiles: the frame as each film table would leave it, drawn once by a small
// engine of its own when the filters open.
import { NEUTRAL_BASE, type Edit } from "../../../src/site/edit";
import { Engine } from "./gl/engine";
import { loadLut, type LookInfo } from "./looks";
import type { Frame } from "./types";

let engine: Engine | null = null;
let baseOf = "";

export async function lookThumbs(frame: Frame, edit: Edit, looks: LookInfo[], edge = 160): Promise<Record<string, string>> {
  engine ??= new Engine();
  const key = `${frame.id}:${frame.v}`;
  if (baseOf !== key) {
    const img = new Image();
    img.src = `/img/${frame.id}-s.jpg?v=${frame.v}`;
    await img.decode();
    engine.setBase(img, frame.start ?? NEUTRAL_BASE);
    baseOf = key;
  }
  const out: Record<string, string> = {};
  const draw = (look: Edit["look"]) => {
    engine!.render({ ...edit, look, grain: 0 }, { edge });
    return engine!.canvas.toDataURL("image/jpeg", 0.8);
  };
  out[""] = (engine.setLut(null), draw(null));
  for (const l of looks) {
    if (!l.file) continue;
    engine.setLut(await loadLut(l.key));
    out[l.key] = draw({ key: l.key, amount: 100 });
  }
  engine.setLut(null);
  return out;
}
