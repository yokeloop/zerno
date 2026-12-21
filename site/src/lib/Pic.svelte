<script lang="ts">
  // A frame as its edit leaves it. The render from the RAF is shown as it is; the
  // camera copy gets the edit drawn over it: turned, levelled, cropped, with the
  // light sliders as CSS filters. `fit` fills the box (the grid) instead of
  // keeping the frame's own proportions.
  import { aspect, cover, filter, source, turned } from "./look";
  import type { Edit, Frame } from "./types";

  let { frame, size = "m", edit = undefined, fit = false, eager = false }: { frame: Frame; size?: "s" | "m"; edit?: Edit | null; fit?: boolean; eager?: boolean } = $props();

  // an edit passed in (the editor's live one) always draws over the camera copy
  const live = $derived(edit !== undefined);
  const e = $derived(live ? edit : frame.edit);
  const src = $derived(live ? { url: `/img/${frame.id}-${size}.jpg?v=${frame.v}`, drawn: true } : source(frame, size));
  const ratio = $derived(src.drawn ? aspect(frame, e) : 0);

  let boxW = $state(0);
  let boxH = $state(0);

  // the levelled picture, scaled so the crop fills the box
  const geo = $derived.by(() => {
    if (!src.drawn || !e || !boxW) return null;
    const [W, H] = turned(frame.w, frame.h, e.turn);
    const c = e.crop ?? { l: 0, t: 0, r: 1, b: 1 };
    let k = boxW / (W * (c.r - c.l));
    if (fit) k = Math.max(boxW / (W * (c.r - c.l)), boxH / (H * (c.b - c.t)));
    const s = cover(e.angle, W, H);
    const cw = W * k, ch = H * k;
    // centre of the crop inside the levelled picture, in px
    const cx = ((c.l + c.r) / 2) * cw, cy = ((c.t + c.b) / 2) * ch;
    return { cw, ch, left: boxW / 2 - cx, top: (fit ? boxH : ch * (c.b - c.t)) / 2 - cy, iw: frame.w * k * s, ih: frame.h * k * s, rot: e.turn * 90 + e.angle };
  });
</script>

<div class={["box", (fit) && "fit"]} bind:clientWidth={boxW} bind:clientHeight={boxH} style:aspect-ratio={!fit && ratio ? ratio : undefined}>
  {#if geo && e}
    <div class="canvas" style:width="{geo.cw}px" style:height="{geo.ch}px" style:left="{geo.left}px" style:top="{geo.top}px">
      <img src={src.url} alt="" loading={eager ? "eager" : "lazy"} draggable="false"
        style:width="{geo.iw}px" style:height="{geo.ih}px" style:transform="translate(-50%, -50%) rotate({geo.rot}deg)" style:filter={filter(e)} />
    </div>
  {:else if !src.drawn}
    <img class={["plain", (fit) && "cover"]} src={src.url} alt="" loading={eager ? "eager" : "lazy"} draggable="false" />
  {/if}
</div>

<style>
  .box { position: relative; overflow: hidden; width: 100%; }
  .box.fit { height: 100%; }
  .canvas { position: absolute; overflow: hidden; }
  .canvas img { position: absolute; left: 50%; top: 50%; max-width: none; user-select: none; }
  .plain { display: block; width: 100%; height: auto; user-select: none; }
  .plain.cover { height: 100%; object-fit: cover; }
</style>
