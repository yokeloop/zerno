<script lang="ts">
  // Before and after under a shutter: the frame's start with the same turn, horizon
  // and crop on the left, the render from the RAF on the right. Drag anywhere.
  import { geometryOf } from "../../../src/site/edit";
  import Pic from "./Pic.svelte";
  import type { Frame } from "./types";

  let { frame }: { frame: Frame } = $props();

  let x = $state(0.5);
  let box: HTMLDivElement | undefined = $state();
  const geometry = $derived(frame.edit ? geometryOf(frame.edit) : null);

  function move(e: PointerEvent) {
    if (!box || (e.type === "pointermove" && e.buttons === 0 && e.pointerType === "mouse")) return;
    const r = box.getBoundingClientRect();
    x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
  }
</script>

<div class="cmp" bind:this={box} onpointerdown={(e) => ((e.currentTarget as Element).setPointerCapture(e.pointerId), move(e))} onpointermove={move} role="presentation">
  <Pic {frame} eager />
  <div class="before" style:clip-path="inset(0 {(1 - x) * 100}% 0 0)">
    <Pic {frame} edit={geometry} eager />
  </div>
  <div class="bar" style:left="{x * 100}%"><span>‹ ›</span></div>
  <div class="lab l">before</div>
  <div class="lab r">after</div>
</div>

<style>
  .cmp { position: relative; touch-action: none; user-select: none; }
  .before { position: absolute; inset: 0; }
  .bar { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: #fff; box-shadow: 0 0 4px #000; pointer-events: none; }
  .bar span { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); background: #fff; color: #000; border-radius: 14px; padding: 3px 8px; font-size: 13px; }
  .lab { position: absolute; top: 8px; font-size: 12px; background: rgba(0, 0, 0, 0.55); padding: 2px 8px; border-radius: 10px; pointer-events: none; }
  .lab.l { left: 8px; }
  .lab.r { right: 8px; }
</style>
