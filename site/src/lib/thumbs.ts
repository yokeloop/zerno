// The tiles of the filters, the presets and the selection's styles: the frame at hand as
// each of them would leave it, drawn by one small engine of its own when they come in sight.
import { NEUTRAL_BASE, type Edit } from "../../../src/site/edit";
import { Engine } from "./gl/engine";
import { loadLut } from "./looks";
import type { Frame } from "./types";

let engine: Engine | null = null;
let baseOf = "";
let line: Promise<unknown> = Promise.resolve();

/**
 * Draw the frame once per item and hand every tile over as it is ready. Jobs go one after
 * another (the engine holds one frame at a time); a job nobody waits for any more stops.
 */
export function drawTiles(frame: Frame, items: { key: string; edit: Edit }[], got: (key: string, src: string) => void, wanted: () => boolean, edge = 160): Promise<void> {
  const job = async () => {
    if (!wanted()) return;
    engine ??= new Engine();
    const key = `${frame.id}:${frame.v}`;
    if (baseOf !== key) {
      const img = new Image();
      img.src = `/img/${frame.id}-s.jpg?v=${frame.v}`;
      await img.decode();
      engine.setBase(img, frame.start ?? NEUTRAL_BASE);
      baseOf = key;
    }
    for (const { key, edit } of items) {
      const lut = edit.look ? await loadLut(edit.look.key) : null;
      if (!wanted()) return;
      engine.setLut(lut);
      engine.render({ ...edit, grain: 0 }, { edge });
      got(key, engine.canvas.toDataURL("image/jpeg", 0.8));
      // the picture under the hand goes first
      await new Promise((r) => setTimeout(r));
    }
  };
  const mine = line.then(job);
  line = mine.catch(() => {});
  return mine;
}
