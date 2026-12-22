<script lang="ts">
  // Sheet: a panel that comes up from the bottom over the screen; tap outside to close.
  import type { Snippet } from "svelte";
  let { open, close, title = "", children }: { open: boolean; close: () => void; title?: string; children: Snippet } = $props();
</script>

{#if open}
  <div class="scrim" onclick={close} role="presentation"></div>
  <div class="sheet" role="dialog">
    <div class="grip"></div>
    {#if title}<div class="title">{title}</div>{/if}
    {@render children()}
  </div>
{/if}

<style>
  .scrim { position: fixed; inset: 0; background: rgba(0, 0, 0, .5); z-index: 40; }
  .sheet { position: fixed; left: 0; right: 0; bottom: 0; z-index: 41; background: var(--panel); border-top: 1px solid var(--line); border-radius: 16px 16px 0 0; padding: 8px 14px calc(env(safe-area-inset-bottom) + 14px); max-height: 80vh; overflow: auto; max-width: 640px; margin: 0 auto; }
  .grip { width: 36px; height: 4px; border-radius: 2px; background: var(--line); margin: 0 auto 10px; }
  .title { font-weight: 600; margin-bottom: 8px; }
</style>
