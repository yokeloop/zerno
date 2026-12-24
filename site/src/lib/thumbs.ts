// The tiles of the filters, the presets and the selection's styles: the frame at hand as
// each of them would leave it, drawn by one small engine of its own when they come in sight.
import { NEUTRAL_BASE, type Edit } from "../../../src/site/edit";
import { Engine } from "./gl/engine";
import { loadLut } from "./looks";
import type { Frame } from "./types";
import { unpacked } from "./unpack";

let engine: Engine | null = null;
let baseOf = "";
let line: Promise<unknown> = Promise.resolve();

async function base(frame: Frame, size: "s" | "m"): Promise<void> {
  const key = `${frame.id}:${frame.v}:${size}`;
  if (baseOf === key) return;
  let img: HTMLImageElement | ImageBitmap;
  if (size === "m") img = await unpacked(frame);
  else {
    img = new Image();
    img.src = `/img/${frame.id}-s.jpg?v=${frame.v}`;
    await img.decode();
  }
  engine!.setBase(img, frame.start ?? NEUTRAL_BASE);
  baseOf = key;
}

/** The whole frame with its edit into a canvas of the page; false when nobody waits for it any more. */
export function drawPeek(frame: Frame, edit: Edit, to: HTMLCanvasElement, edge: number, wanted: () => boolean): Promise<boolean> {
  const mine = line.then(async () => {
    if (!wanted()) return false;
    engine ??= new Engine();
    await base(frame, "m");
    const lut = edit.look && !edit.look.key.startsWith("preset:") ? await loadLut(edit.look.key) : null;
    if (!wanted()) return false;
    engine.setLut(lut);
    const { w, h } = engine.render(edit, { edge });
    to.width = w;
    to.height = h;
    to.getContext("2d")!.drawImage(engine.canvas, 0, 0, w, h);
    return true;
  });
  line = mine.catch(() => {});
  return mine;
}

/**
 * Draw the frame once per item and hand every tile over as it is ready. Jobs go one after
 * another (the engine holds one frame at a time); a job nobody waits for any more stops.
 */
export function drawTiles(frame: Frame, items: { key: string; edit: Edit }[], got: (key: string, src: string) => void, wanted: () => boolean, edge = 160): Promise<void> {
  const job = async () => {
    if (!wanted()) return;
    engine ??= new Engine();
    await base(frame, "s");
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
