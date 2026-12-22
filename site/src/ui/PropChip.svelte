<script lang="ts">
  // PropChip: a property over the phone's slider: its word, or its round icon when the
  // photographer chose icons. An amber dot when changed, the chosen one is lit.
  import { ICONS } from "../lib/icons";
  let { label, changed = false, on = false, icon = "", onclick }: { label: string; changed?: boolean; on?: boolean; icon?: string; onclick: () => void } = $props();
</script>

{#if icon && ICONS[icon]}
  <button class={["r", on && "on"]} {onclick} aria-label={label} title={label}>
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d={ICONS[icon]} /></svg>
    {#if changed}<span class="mark"></span>{/if}
  </button>
{:else}
  <button class={["p", on && "on"]} {onclick}><span class={["dot", changed && "set"]}></span>{label}</button>
{/if}

<style>
  .p { flex: none; height: 38px; padding: 0 13px; border-radius: 19px; border: 1px solid var(--line); background: none; font-size: 13px; color: var(--dim); display: inline-flex; align-items: center; gap: 6px; }
  .p.on { color: var(--fg); border-color: var(--fg); }
  .dot { width: 5px; height: 5px; border-radius: 50%; background: transparent; }
  .dot.set { background: var(--acc); }
  .r { position: relative; flex: none; width: 46px; height: 46px; padding: 0; border-radius: 50%; border: 1.5px solid var(--line); background: none; color: var(--dim); display: inline-flex; align-items: center; justify-content: center; }
  .r.on { color: var(--fg); border-color: var(--acc); }
  .mark { position: absolute; top: 2px; right: 2px; width: 7px; height: 7px; border-radius: 50%; background: var(--acc); }
</style>
