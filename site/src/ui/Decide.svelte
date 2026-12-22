<script lang="ts">
  // Decide: reject, stars and pick in one row. A second press takes the decision back.
  let { flag, stars, set }: { flag: -1 | 0 | 1; stars: number; set: (c: { flag?: -1 | 0 | 1; stars?: number }) => void } = $props();
</script>

<div class="dec">
  <button class={["x", flag === -1 && "on"]} onclick={() => set({ flag: flag === -1 ? 0 : -1 })} aria-label="Reject (X)" title="Reject (X)" aria-pressed={flag === -1}>✕</button>
  <div class="stars">
    {#each [1, 2, 3, 4, 5] as n (n)}<button class={[n <= stars && "on"]} onclick={() => set({ stars: stars === n ? 0 : n })} aria-label="{n} stars" title="{n} (key {n})">★</button>{/each}
  </div>
  <button class={["p", flag === 1 && "on"]} onclick={() => set({ flag: flag === 1 ? 0 : 1 })} aria-label="Pick (P)" title="Pick (P)" aria-pressed={flag === 1}>✓</button>
</div>

<style>
  .dec { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .x, .p { width: 64px; height: 44px; border-radius: 10px; border: 1px solid var(--line); background: var(--panel); font-size: 18px; }
  .x.on { background: var(--rej); border-color: var(--rej); color: #000; }
  .p.on { background: var(--pick); border-color: var(--pick); color: #000; }
  .stars { display: flex; }
  .stars button { width: 36px; height: 44px; border: 0; padding: 0; background: none; color: #555; font-size: 24px; line-height: 1; }
  .stars .on { color: var(--star); }
</style>
