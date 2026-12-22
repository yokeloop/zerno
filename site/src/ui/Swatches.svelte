<script lang="ts">
  // Swatches: the eight colours of the mixer, one chosen; a dot under a colour that was moved.
  import { COLORS, COLOR_NAMES, type Color, type Mixer } from "../../../src/site/edit";
  let { mixer, value = $bindable() }: { mixer: Mixer | undefined; value: Color } = $props();
</script>

<div class="sw">
  {#each COLORS as c (c)}
    <button class={[value === c && "on"]} style:--c={COLOR_NAMES[c][1]} onclick={() => (value = c)} aria-label={COLOR_NAMES[c][0]} title={COLOR_NAMES[c][0]}><i></i><b class={[mixer?.[c] && "set"]}></b></button>
  {/each}
</div>

<style>
  .sw { display: flex; justify-content: space-between; max-width: 420px; }
  button { flex: 1; min-width: 0; height: 44px; border: 0; padding: 0; background: none; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; }
  i { width: 24px; height: 24px; border-radius: 50%; background: var(--c); }
  .on i { box-shadow: 0 0 0 2px var(--bg), 0 0 0 4px var(--fg); }
  b { width: 5px; height: 5px; border-radius: 50%; }
  b.set { background: var(--acc); }
</style>
