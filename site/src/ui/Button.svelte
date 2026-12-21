<script lang="ts">
  // Button: primary (amber, one per screen), secondary (outlined), ghost (text), danger.
  import type { Snippet } from "svelte";
  let { kind = "secondary", small = false, disabled = false, onclick, children, title }: { kind?: "primary" | "secondary" | "ghost" | "danger"; small?: boolean; disabled?: boolean; onclick?: (e: MouseEvent) => void; children: Snippet; title?: string } = $props();
</script>

<button class={["b", kind, small && "small"]} {disabled} {onclick} {title}>{@render children()}</button>

<style>
  .b { height: 44px; padding: 0 18px; border-radius: var(--r10); border: 1px solid transparent; font-weight: 500; white-space: nowrap; display: inline-flex; align-items: center; justify-content: center; gap: 6px; }
  .small { height: 32px; padding: 0 12px; font-size: 13px; border-radius: 8px; }
  .primary { background: var(--acc); color: var(--on-acc); font-weight: 600; }
  .secondary { background: none; border-color: var(--line); }
  .ghost { background: none; color: var(--dim); }
  .ghost:hover { color: var(--fg); }
  .danger { background: none; border-color: var(--rej); color: var(--rej); }
  .b:disabled { opacity: .4; cursor: default; }
</style>
