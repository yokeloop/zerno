<script lang="ts">
  // HistoryStep: one line of the history, newest on top as in Lightroom Classic. Steps after
  // the one chosen are greyed until a new change drops them. `mark` notes a version rendered here.
  let { label, at = "", current = false, after = false, mark = "", onclick }: { label: string; at?: string; current?: boolean; after?: boolean; mark?: string; onclick?: () => void } = $props();
</script>

{#if mark}<div class="mark">{mark}</div>{/if}
<button class={["hs", current && "cur", after && "after"]} {onclick}>
  <span class="l">{label}</span><span class="at">{at}</span>
</button>

<style>
  .hs { display: flex; width: 100%; justify-content: space-between; gap: 8px; background: none; border: 0; padding: 5px 8px; border-radius: 6px; text-align: left; font-size: 13px; }
  .hs:hover { background: var(--raised); }
  .cur { background: var(--raised); color: var(--acc); }
  .after { color: var(--faint); }
  .l { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .at { color: var(--faint); font-size: 11px; flex: none; }
  .mark { font-size: 11px; color: var(--pick); padding: 6px 8px 2px; border-top: 1px solid var(--hair); }
</style>
