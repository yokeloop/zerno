<script lang="ts" generics="T extends string">
  // TabBar: the phone's tabs at the bottom.
  let { tabs, value, onpick }: { tabs: { key: T; label: string; icon: string }[]; value: T; onpick: (k: T) => void } = $props();
</script>

<nav class="tabs">
  {#each tabs as t (t.key)}
    <button class={[value === t.key && "on"]} onclick={() => onpick(t.key)}><span class="ic">{t.icon}</span>{t.label}</button>
  {/each}
</nav>

<style>
  .tabs { display: flex; justify-content: space-around; border-top: 1px solid var(--hair); background: var(--bg); padding: 6px 0 calc(env(safe-area-inset-bottom) + 6px); position: sticky; bottom: 0; z-index: 5; }
  button { background: none; border: 0; display: flex; flex-direction: column; align-items: center; gap: 2px; font-size: 11px; color: var(--dim); padding: 2px 16px; }
  .ic { font-size: 18px; }
  .on { color: var(--acc); }
</style>
