<script lang="ts">
  // FilterTile: a filter, a preset or a style of the selection shown on the frame itself (or
  // its name when the look has no preview and only the agent's render shows it).
  // `sub` is a second line, `count` a small number on the picture: how many frames wear it.
  // `dots` are its variants from dark to light: a tap on the chosen tile goes to the next one.
  let { name, sub = "", count = 0, title = "", src = null, on = false, dots, onclick }: { name: string; sub?: string; count?: number; dots?: { n: number; at: number; pick: (i: number) => void }; title?: string; src?: string | null; on?: boolean; onclick: () => void } = $props();
</script>

<div class={["ft", on && "on"]}>
<button class="hit" title={title || name} onclick={() => (on && dots && dots.n > 1 ? dots.pick((dots.at + 1) % dots.n) : onclick())}>
  <div class="pic">
    {#if src}<img {src} alt="" draggable="false" />{:else}<span class="np">render<br />only</span>{/if}
    {#if count > 1}<b class="ct">×{count}</b>{/if}
  </div>
  <div class="n">{name}</div>
  {#if sub}<div class="s">{sub}</div>{/if}
</button>
{#if dots && dots.n > 1}
  <div class="dots">
    {#each Array(dots.n) as _, i}<button class={[i === dots.at && "at"]} onclick={() => dots.pick(i)} aria-label="Variant {i + 1} of {dots.n}, from dark to light" style:--l="{25 + (65 * i) / (dots.n - 1)}%"></button>{/each}
  </div>
{/if}
</div>

<style>
  .ft { flex: none; width: var(--tile, 76px); min-width: 0; }
  .hit { display: block; width: 100%; background: none; border: 0; padding: 0; text-align: center; }
  .dots { display: flex; justify-content: center; }
  .dots button { flex: 0 1 18px; height: 18px; border: 0; padding: 0; background: none; display: flex; align-items: center; justify-content: center; }
  .dots button::before { content: ""; width: 8px; height: 8px; border-radius: 50%; background: hsl(0 0% var(--l)); }
  .on .dots .at::before { box-shadow: 0 0 0 2px #000, 0 0 0 3.5px var(--acc); }
  .pic { position: relative; width: 100%; aspect-ratio: 4 / 5; border-radius: 6px; overflow: hidden; background: var(--raised); display: flex; align-items: center; justify-content: center; box-shadow: 0 0 0 1px var(--hair); }
  .on .pic { box-shadow: 0 0 0 2px var(--acc); }
  img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .np { font-size: 10px; color: var(--faint); line-height: 1.2; }
  .ct { position: absolute; right: 4px; bottom: 4px; padding: 1px 5px; border-radius: 8px; background: rgba(0, 0, 0, .65); font-size: 10px; font-weight: 500; }
  .n, .s { font-size: 11px; color: var(--dim); margin-top: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .s { font-size: 10px; color: var(--faint); margin-top: 0; }
  .on .n { color: var(--fg); }
  @media (pointer: coarse) { .n { font-size: 13px; } .s { font-size: 12px; } .ct { font-size: 12px; } .dots button { height: 26px; } .dots button::before { width: 10px; height: 10px; } }
</style>
