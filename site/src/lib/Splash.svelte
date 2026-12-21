<script lang="ts">
  // The loading screen: the mark gathers while the library comes in.
  import Mark from "../ui/Mark.svelte";
  let { note = "" }: { note?: string } = $props();
</script>

<div class="splash">
  <div class="c"><Mark size={104} gather /><div class="w">grain</div></div>
  {#if note}<div class="note">{note}</div>{/if}
</div>

<style>
  .splash { position: fixed; inset: 0; z-index: 60; background: radial-gradient(circle at 50% 44%, #1d1a14 0, var(--bg) 55%); display: flex; flex-direction: column; align-items: center; justify-content: center; }
  .c { display: flex; flex-direction: column; align-items: center; gap: 16px; margin-top: -60px; }
  .w { font-size: 32px; font-weight: 600; letter-spacing: -0.03em; }
  .note { position: absolute; bottom: calc(env(safe-area-inset-bottom) + 90px); font-size: 12px; color: var(--dim); }
</style>
