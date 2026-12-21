<script lang="ts">
  // Chip: a filter or a choice in a row; `on` is the chosen one.
  import type { Snippet } from "svelte";
  let { on = false, onclick, children }: { on?: boolean; onclick?: () => void; children: Snippet } = $props();
</script>

<button class={["c", on && "on"]} {onclick}>{@render children()}</button>

<style>
  .c { height: 32px; padding: 0 12px; border-radius: 16px; border: 1px solid var(--line); background: none; font-size: 13px; white-space: nowrap; flex: none; }
  .on { background: var(--fg); color: var(--bg); border-color: var(--fg); }
</style>
