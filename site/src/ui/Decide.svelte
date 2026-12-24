<script lang="ts">
  // Decide: reject, stars and pick in one glass bar over the picture, drawn like the other
  // glyphs: no blocks of colour, the decision taken colours its glyph and the edge of the bar
  // (photographer, 2026-12-24). A second press takes the decision back.
  import { ICONS } from "../lib/icons";
  let { flag, stars, set }: { flag: -1 | 0 | 1; stars: number; set: (c: { flag?: -1 | 0 | 1; stars?: number }) => void } = $props();
</script>

{#snippet glyph(d: string, size: number)}<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path {d} /></svg>{/snippet}

<div class={["dec glass", flag === 1 && "picked", flag === -1 && "rejected"]} role="group" aria-label="Decision">
  <button class={["x", flag === -1 && "on"]} onclick={() => set({ flag: flag === -1 ? 0 : -1 })} aria-label="Reject (X)" title="Reject (X)" aria-pressed={flag === -1}>{@render glyph(ICONS.cross, 22)}</button>
  {#each [1, 2, 3, 4, 5] as n (n)}<button class={["s", n <= stars && "on"]} onclick={() => set({ stars: stars === n ? 0 : n })} aria-label="{n} stars" title="{n} (key {n})">{@render glyph(ICONS.star, 20)}</button>{/each}
  <button class={["p", flag === 1 && "on"]} onclick={() => set({ flag: flag === 1 ? 0 : 1 })} aria-label="Pick (P)" title="Pick (P)" aria-pressed={flag === 1}>{@render glyph(ICONS.tick, 22)}</button>
</div>

<style>
  .dec { display: inline-flex; align-items: center; height: 46px; padding: 0 3px; border-radius: 23px; }
  .picked { border-color: color-mix(in srgb, var(--pick) 70%, transparent); }
  .rejected { border-color: color-mix(in srgb, var(--rej) 80%, transparent); }
  button { height: 44px; border: 0; padding: 0; background: none; display: grid; place-items: center; color: #fff; touch-action: manipulation; }
  .x, .p { width: 46px; }
  .s { width: 30px; color: rgba(255, 255, 255, .6); }
  .s.on { color: var(--star); } .s.on :global(path) { fill: currentColor; }
  .x.on { color: var(--rej); } .p.on { color: var(--pick); }
  .x.on :global(path), .p.on :global(path) { stroke-width: 3; }
  @media (hover: hover) { button:hover { color: var(--fg); } .s:hover { color: var(--star); } .x:hover { color: var(--rej); } .p:hover { color: var(--pick); } }
  /* the hand on the phone: larger, and the decision answers with a short beat */
  @media (pointer: coarse) {
    .dec { height: 54px; border-radius: 27px; } button { height: 52px; }
    .x, .p { width: 54px; } .x :global(svg), .p :global(svg) { width: 27px; height: 27px; }
    .s { width: 35px; } .s :global(svg) { width: 24px; height: 24px; }
  }
  .on :global(svg) { animation: beat .22s cubic-bezier(.2, .7, .2, 1); }
  @keyframes beat { 40% { transform: scale(1.3); } }
</style>
