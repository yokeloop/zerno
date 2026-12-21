<script lang="ts">
  import Pic from "./lib/Pic.svelte";
  import type { Frame, Summary } from "./lib/types";

  let { sel, shown, filter = $bindable(), open, home }: { sel: { summary: Summary; frames: Frame[] }; shown: Frame[]; filter: string; open: (f: Frame) => void; home: () => void } = $props();

  const counts = $derived({
    all: sel.frames.length,
    open: sel.frames.filter((f) => f.flag === 0).length,
    pick: sel.frames.filter((f) => f.flag === 1).length,
    rej: sel.frames.filter((f) => f.flag === -1).length,
    stars: sel.frames.filter((f) => f.stars > 0).length,
    edited: sel.frames.filter((f) => f.edit !== null).length,
  });
  const FILTERS: [keyof typeof counts, string][] = [["all", "All"], ["open", "Unmarked"], ["pick", "Picked"], ["rej", "Rejected"], ["stars", "★ 1+"], ["edited", "Edited"]];
</script>

<header>
  <h1><button class="back" onclick={home}>‹</button> {sel.summary.title}</h1>
  {#if sel.summary.note}<div class="note">{sel.summary.note}</div>{/if}
  <div class="chips">
    {#each FILTERS as [k, t] (k)}
      <button class={["chip", (filter === k) && "on"]} onclick={() => (filter = k)}>{t} {counts[k]}</button>
    {/each}
  </div>
</header>
<main>
  {#if shown.length}
    <div class="grid">
      {#each shown as f (f.id)}
        <button class={["cell", (f.flag === 1) && "pick", (f.flag === -1) && "rej"]} onclick={() => open(f)}>
          <Pic frame={f} size="s" fit />
          {#if f.stars}<span class="stars">{"★".repeat(f.stars)}</span>{/if}
          {#if f.group !== null}<span class="grp">≈{f.group}</span>{/if}
          {#if f.edit}<span class={["ed", (f.edit_state === "pending") && "wait"]}>✎</span>{/if}
          {#if f.note}<span class="dot"></span>{/if}
        </button>
      {/each}
    </div>
    <div class="keys">Keys in the viewer: ← → move · P pick · X reject · U clear · 0–5 stars · E edit · Esc close</div>
  {:else}
    <div class="empty">No frames here.</div>
  {/if}
</main>

<style>
  header { position: sticky; top: 0; z-index: 5; background: rgba(17, 17, 17, 0.94); backdrop-filter: blur(8px); padding: calc(env(safe-area-inset-top) + 10px) 14px 10px; border-bottom: 1px solid var(--line); }
  h1 { font-size: 17px; margin: 0; font-weight: 600; display: flex; gap: 8px; align-items: baseline; }
  .back { background: none; border: 0; color: var(--dim); font-size: 20px; padding: 0 6px 0 0; }
  .note { color: var(--dim); font-size: 13px; margin-top: 4px; }
  .chips { display: flex; gap: 6px; margin-top: 10px; overflow-x: auto; scrollbar-width: none; }
  .chip { border: 1px solid var(--line); border-radius: 16px; padding: 4px 11px; font-size: 13px; color: var(--dim); white-space: nowrap; background: none; }
  .chip.on { color: var(--fg); border-color: var(--fg); }
  main { padding: 10px 10px calc(env(safe-area-inset-bottom) + 20px); }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(112px, 1fr)); gap: 4px; }
  @media (min-width: 900px) { .grid { grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 6px; } }
  .cell { position: relative; aspect-ratio: 1; background: #1b1a19; overflow: hidden; border-radius: 3px; border: 0; padding: 0; display: block; }
  .cell.rej :global(img) { opacity: 0.28; filter: grayscale(1) !important; }
  .cell.pick { outline: 3px solid var(--pick); outline-offset: -3px; }
  .stars { position: absolute; left: 4px; bottom: 3px; font-size: 11px; text-shadow: 0 0 3px #000, 0 0 2px #000; color: var(--star); }
  .grp { position: absolute; right: 0; top: 0; font-size: 10px; padding: 1px 5px; background: rgba(0, 0, 0, 0.6); color: var(--acc); border-bottom-left-radius: 4px; }
  .ed { position: absolute; left: 4px; top: 2px; font-size: 13px; color: var(--fg); text-shadow: 0 0 3px #000; }
  .ed.wait { color: var(--star); }
  .dot { position: absolute; right: 5px; bottom: 5px; width: 7px; height: 7px; border-radius: 50%; background: var(--acc); box-shadow: 0 0 2px #000; }
  .empty { color: var(--dim); text-align: center; padding: 40px 0; }
  .keys { color: var(--dim); font-size: 12px; text-align: center; padding-top: 18px; }
  @media (hover: none) { .keys { display: none; } }
</style>
