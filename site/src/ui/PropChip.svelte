<script lang="ts">
  // PropChip: a property under the phone's slider. Shows its name and a dot when changed;
  // the chosen one is lit.
  let { label, changed = false, on = false, onclick }: { label: string; changed?: boolean; on?: boolean; onclick: () => void } = $props();
</script>

<button class={["p", on && "on"]} {onclick}>
  <span class={["dot", changed && "set"]}></span>{label}
</button>

<style>
  .p { flex: none; height: 34px; padding: 0 12px; border-radius: 17px; border: 1px solid var(--line); background: none; font-size: 13px; color: var(--dim); display: inline-flex; align-items: center; gap: 6px; }
  .on { color: var(--fg); border-color: var(--fg); }
  .dot { width: 5px; height: 5px; border-radius: 50%; background: transparent; }
  .dot.set { background: var(--acc); }
</style>
