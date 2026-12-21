<script lang="ts">
  // Thumb: a frame in a grid, 4:5. Its states: picked (green edge), rejected (dimmed with ✕),
  // stars, edited (amber dot), waiting for the agent (amber ring), near-duplicates (blue number).
  import { source } from "../lib/look";
  import type { Frame } from "../lib/types";
  let { frame, onclick, selected = false }: { frame: Frame; onclick?: () => void; selected?: boolean } = $props();
  const src = $derived(source(frame, "s"));
</script>

<button class={["th", frame.flag === 1 && "pick", frame.flag === -1 && "rej", selected && "sel"]} {onclick}>
  <img src={src.url} alt="" loading="lazy" draggable="false" />
  <div class="marks">
    {#if frame.stars}<span class="stars">{"★".repeat(frame.stars)}</span>{/if}
    {#if frame.group !== null}<span class="grp">≈{frame.group}</span>{/if}
  </div>
  {#if frame.flag === -1}<span class="x">✕</span>{/if}
  {#if frame.edit_state === "pending"}<span class="wait" title="the agent renders it from the RAF"></span>
  {:else if frame.edit}<span class="ed" title="edited"></span>{/if}
</button>

<style>
  .th { position: relative; display: block; width: 100%; aspect-ratio: 4 / 5; padding: 0; border: 0; border-radius: 4px; overflow: hidden; background: var(--panel); }
  img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .pick { box-shadow: inset 0 0 0 2px var(--pick); }
  .pick img { outline: 2px solid var(--pick); outline-offset: -2px; }
  .rej img { opacity: .35; }
  .sel { box-shadow: 0 0 0 2px var(--fg); }
  .marks { position: absolute; left: 4px; bottom: 3px; right: 4px; display: flex; justify-content: space-between; font-size: 11px; text-shadow: 0 0 3px #000; pointer-events: none; }
  .stars { color: var(--star); }
  .grp { color: var(--group); margin-left: auto; }
  .x { position: absolute; top: 3px; left: 5px; color: var(--rej); font-size: 13px; }
  .ed, .wait { position: absolute; top: 5px; right: 5px; width: 7px; height: 7px; border-radius: 50%; background: var(--acc); }
  .wait { background: none; box-shadow: 0 0 0 2px var(--acc); }
</style>
