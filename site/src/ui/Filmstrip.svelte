<script lang="ts">
  // Filmstrip: the frames one walks through, the current one in the middle. The marks are
  // the grid's: green edge picked, dimmed rejected, amber dot edited, ring waiting for the agent.
  import Pic from "../lib/Pic.svelte";
  import type { Frame } from "../lib/types";
  let { list, current, go, h = 72 }: { list: Frame[]; current: Frame; go: (f: Frame) => void; h?: number } = $props();
  let strip = $state<HTMLDivElement>();
  let first = true;
  $effect(() => {
    const el = strip?.querySelector<HTMLElement>(`[data-id="${current.id}"]`);
    if (!strip || !el) return;
    strip.scrollTo({ left: el.offsetLeft - (strip.clientWidth - el.offsetWidth) / 2, behavior: first ? "instant" : "smooth" });
    first = false;
  });
</script>

<div class="strip" bind:this={strip} style:--h="{h}px" onwheel={(e) => !e.deltaX && ((e.currentTarget as HTMLElement).scrollLeft += e.deltaY)}>
  {#each list as f (f.id)}
    <button data-id={f.id} class={["t", f.id === current.id && "on", f.flag === 1 && "pick", f.flag === -1 && "rej"]} onclick={() => go(f)} aria-label="Frame {f.id}">
      <Pic frame={f} size="s" fit />
      {#if f.stars}<span class="st">{f.stars}★</span>{/if}
      {#if f.edit_state === "pending"}<span class="dot wait"></span>{:else if f.edit}<span class="dot"></span>{/if}
    </button>
  {/each}
</div>

<style>
  .strip { position: relative; display: flex; gap: 4px; overflow-x: auto; scrollbar-width: none; padding: 4px 10px; }
  .strip::-webkit-scrollbar { display: none; }
  .t { position: relative; flex: none; height: var(--h); width: calc(var(--h) * .8); padding: 0; border: 0; border-radius: 4px; overflow: hidden; background: var(--panel); }
  .t.rej :global(img) { opacity: .3; }
  .t::after { content: ""; position: absolute; inset: 0; border-radius: 4px; pointer-events: none; }
  .t.pick::after { box-shadow: inset 0 0 0 2px var(--pick); }
  .t.on::after { box-shadow: inset 0 0 0 2px var(--fg); }
  .st { position: absolute; left: 4px; bottom: 2px; font-size: 10px; color: var(--star); text-shadow: 0 0 3px #000; }
  .dot { position: absolute; right: 5px; top: 5px; width: 6px; height: 6px; border-radius: 50%; background: var(--acc); box-shadow: 0 0 2px #000; }
  .dot.wait { background: none; box-shadow: 0 0 0 2px var(--acc); }
</style>
