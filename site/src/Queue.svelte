<script lang="ts">
  // The queue has three sources, each with a life of its own: Instagram, Threads, Pinterest (photographer, 2026-12-29).
  import Instagram from "./QueueInstagram.svelte";
  import Pins from "./QueuePins.svelte";
  import Threads from "./QueueThreads.svelte";
  let { at, go }: { at: string | null; go: (to: string, replace?: boolean) => void } = $props();
  const TABS = [{ key: "instagram", label: "Instagram" }, { key: "threads", label: "Threads" }, { key: "pinterest", label: "Pinterest" }];
  const tab = $derived(TABS.some((t) => t.key === at) ? at : "instagram");
</script>

<div class="tabs" role="tablist">
  {#each TABS as t (t.key)}<button role="tab" aria-selected={tab === t.key} class={[tab === t.key && "on"]} onclick={() => go(t.key === "instagram" ? "/queue" : `/queue?at=${t.key}`, true)}>{t.label}</button>{/each}
</div>
{#if tab === "threads"}<Threads />{:else if tab === "pinterest"}<Pins />{:else}<Instagram {go} />{/if}

<style>
  .tabs { display: flex; margin: 0 14px 10px; border-bottom: 1px solid var(--hair); }
  .tabs button { flex: 1; min-height: 48px; padding: 0 8px; border: 0; background: none; color: var(--dim); font-size: 15px; border-bottom: 2px solid transparent; margin-bottom: -1px; }
  .tabs button.on { color: var(--fg); border-color: var(--acc); font-weight: 600; }
  @media (min-width: 900px) { .tabs { margin: 0 24px 10px; } .tabs button { flex: none; padding: 0 20px; } }
</style>
