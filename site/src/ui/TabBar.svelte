<script lang="ts" generics="T extends string">
  // TabBar: the phone's tabs at the bottom. `icon` names one of the glyphs below.
  let { tabs, value, onpick, badge = {} }: { tabs: { key: T; label: string; icon: string }[]; value: T; onpick: (k: T) => void; badge?: Partial<Record<T, number>> } = $props();
  const ICONS: Record<string, string> = {
    library: "M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z",
    albums: "M4 7h16v13H4zM7 3.5h10",
    queue: "M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17M12 7v5l3 2",
    agent: "M4 19c2-6 14-6 16 0M12 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8",
  };
</script>

<nav class="tabs">
  {#each tabs as t (t.key)}
    <button class={[value === t.key && "on"]} onclick={() => onpick(t.key)}>
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d={ICONS[t.icon] ?? ""} /></svg>
      {t.label}
      {#if badge[t.key]}<span class="badge">{badge[t.key]}</span>{/if}
    </button>
  {/each}
</nav>

<style>
  .tabs { display: flex; justify-content: space-around; border-top: 1px solid var(--hair); background: var(--bg); padding: 6px 0 calc(env(safe-area-inset-bottom) + 6px); position: sticky; bottom: 0; z-index: 5; margin-top: auto; }
  button { position: relative; background: none; border: 0; display: flex; flex-direction: column; align-items: center; gap: 4px; font-size: 13px; color: var(--dim); padding: 4px 16px; min-height: 52px; touch-action: manipulation; }
  .on { color: var(--acc); }
  .badge { position: absolute; top: -3px; right: 8px; min-width: 16px; height: 18px; padding: 0 5px; border-radius: 9px; background: var(--acc); color: var(--on-acc); font-size: 11px; font-weight: 700; display: flex; align-items: center; justify-content: center; }
</style>
