<script lang="ts">
  // FilterTile: a filter shown on the frame itself (or its name when the look has no
  // preview and only the agent's render shows it).
  let { name, src = null, on = false, onclick }: { name: string; src?: string | null; on?: boolean; onclick: () => void } = $props();
</script>

<button class={["ft", on && "on"]} {onclick}>
  <div class="pic">
    {#if src}<img {src} alt="" draggable="false" />{:else}<span class="np">render<br />only</span>{/if}
  </div>
  <div class="n">{name}</div>
</button>

<style>
  .ft { flex: none; width: 76px; background: none; border: 0; padding: 0; text-align: center; }
  .pic { width: 76px; height: 95px; border-radius: 6px; overflow: hidden; background: var(--raised); display: flex; align-items: center; justify-content: center; box-shadow: 0 0 0 1px var(--hair); }
  .on .pic { box-shadow: 0 0 0 2px var(--acc); }
  img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .np { font-size: 10px; color: var(--faint); line-height: 1.2; }
  .n { font-size: 11px; color: var(--dim); margin-top: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .on .n { color: var(--fg); }
</style>
