<script lang="ts">
  // A neighbour of the frame on the screen, whole and ready before the finger asks for it: the
  // render from the RAF, or the edit drawn once by the small engine while nothing else goes on.
  // Until either is there the grid's own copy stands in its place. The frame on the screen has
  // one too: it covers the stage while that develops the new frame, so nothing blinks.
  import Pic from "./Pic.svelte";
  import { aspect } from "./look";
  import { drawPeek } from "./thumbs";
  import type { Edit, Frame } from "./types";
  let { frame, edit, shift, on, wait, quiet }: { frame: Frame; /** what the editor would open it with */ edit: Edit; /** screens to the side */ shift: number; on: boolean; /** ms before it is drawn */ wait: number; /** nothing is under the finger */ quiet: () => boolean } = $props();

  const render = $derived(frame.rv && frame.edit_state === "applied" ? `/img/${frame.id}-r-${frame.rv}.jpg` : "");
  let canvas = $state<HTMLCanvasElement>(), drawn = $state(false);
  $effect(() => {
    if (render || !canvas) return;
    const f = $state.snapshot(frame) as Frame, e = $state.snapshot(edit) as Edit, c = canvas;
    let alive = true, t = setTimeout(function draw() {
      if (!quiet()) return void (t = setTimeout(draw, 300));
      drawPeek(f, e, c, Math.min(1000, Math.round(Math.max(innerWidth, innerHeight * 0.6) * Math.min(devicePixelRatio || 1, 2))), () => alive).then((ok) => ok && (drawn = true)).catch(() => {});
    }, wait);
    return () => ((alive = false), clearTimeout(t));
  });
</script>

<div class={["peek", on && "on"]} style:transform="translate3d(calc({shift} * (100% + 16px)), 0, 0)" aria-hidden="true">
  <div class="fit" style:--q={aspect(frame, edit)}>
    <Pic {frame} size="s" fit eager />
    {#if render}<img src={render} alt="" decoding="async" draggable="false" />
    {:else}<canvas class={{ drawn }} bind:this={canvas}></canvas>{/if}
  </div>
</div>

<style>
  .peek { position: absolute; inset: 0; display: grid; place-items: center; container-type: size; visibility: hidden; pointer-events: none; }
  .on { visibility: visible; background: #000; }
  .fit { position: relative; width: min(100cqw, 100cqh * var(--q)); aspect-ratio: var(--q); overflow: hidden; }
  img, canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
  canvas { opacity: 0; } .drawn { opacity: 1; }
</style>
