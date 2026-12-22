<script lang="ts">
  // IconButton: a square 40 px button with a glyph; `on` marks a mode that is active.
  import type { Snippet } from "svelte";
  let { label, on = false, dim = false, onclick, children, size = 40 }: { label: string; on?: boolean; dim?: boolean; onclick?: (e: MouseEvent) => void; children: Snippet; size?: number } = $props();
</script>

<button class={["i", on && "on", dim && "dim"]} aria-label={label} title={label} {onclick} style:width="{size}px" style:height="{size}px">{@render children()}</button>

<style>
  .i { border-radius: var(--r10); border: 0; background: none; display: inline-flex; align-items: center; justify-content: center; font-size: 18px; color: var(--fg); flex: none; }
  .i:hover { background: var(--raised); }
  .dim { opacity: .35; }
  .on { background: var(--raised); color: var(--acc); }
</style>
