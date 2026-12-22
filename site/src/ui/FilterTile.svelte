<script lang="ts">
  // FilterTile: a filter, a preset or a style of the selection shown on the frame itself (or
  // its name when the look has no preview and only the agent's render shows it).
  // `sub` is a second line, `count` a small number on the picture: how many frames wear it.
  let { name, sub = "", count = 0, title = "", src = null, on = false, onclick }: { name: string; sub?: string; count?: number; title?: string; src?: string | null; on?: boolean; onclick: () => void } = $props();
</script>

<button class={["ft", on && "on"]} title={title || name} {onclick}>
  <div class="pic">
    {#if src}<img {src} alt="" draggable="false" />{:else}<span class="np">render<br />only</span>{/if}
    {#if count > 1}<b class="ct">×{count}</b>{/if}
  </div>
  <div class="n">{name}</div>
  {#if sub}<div class="s">{sub}</div>{/if}
</button>

<style>
  .ft { flex: none; width: var(--tile, 76px); min-width: 0; background: none; border: 0; padding: 0; text-align: center; }
  .pic { position: relative; width: 100%; aspect-ratio: 4 / 5; border-radius: 6px; overflow: hidden; background: var(--raised); display: flex; align-items: center; justify-content: center; box-shadow: 0 0 0 1px var(--hair); }
  .on .pic { box-shadow: 0 0 0 2px var(--acc); }
  img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .np { font-size: 10px; color: var(--faint); line-height: 1.2; }
  .ct { position: absolute; right: 4px; bottom: 4px; padding: 1px 5px; border-radius: 8px; background: rgba(0, 0, 0, .65); font-size: 10px; font-weight: 500; }
  .n, .s { font-size: 11px; color: var(--dim); margin-top: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .s { font-size: 10px; color: var(--faint); margin-top: 0; }
  .on .n { color: var(--fg); }
</style>
