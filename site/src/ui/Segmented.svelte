<script lang="ts" generics="T extends string">
  // Segmented: two to four modes side by side.
  let { options, value = $bindable() }: { options: { key: T; label: string }[]; value: T } = $props();
</script>

<div class="seg">
  {#each options as o (o.key)}
    <button class={[value === o.key && "on"]} onclick={() => (value = o.key)}>{o.label}</button>
  {/each}
</div>

<style>
  .seg { display: inline-flex; background: var(--raised); border-radius: var(--r10); padding: 3px; gap: 2px; }
  .seg button { border: 0; background: none; padding: 6px 12px; border-radius: 8px; font-size: 13px; color: var(--dim); }
  .seg button.on { background: var(--bg); color: var(--fg); }
</style>
