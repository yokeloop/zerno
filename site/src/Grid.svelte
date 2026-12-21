<script lang="ts">
  // A selection: frames 4:5 by place, filters on top. Picked frames have a green edge,
  // rejected ones are dimmed, an amber dot is an edit (a ring while the agent renders it).
  import Pic from "./lib/Pic.svelte";
  import type { Frame, Summary } from "./lib/types";
  import Chip from "./ui/Chip.svelte";
  import TopBar from "./ui/TopBar.svelte";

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
  // frames in the order the agent gave, cut where the place changes
  const places = $derived.by(() => {
    const out: { place: string; frames: Frame[] }[] = [];
    for (const f of shown) {
      const p = f.place || "Place not set";
      if (out.at(-1)?.place === p) out.at(-1)!.frames.push(f);
      else out.push({ place: p, frames: [f] });
    }
    return out;
  });
</script>

<TopBar title={sel.summary.title} sub={`${counts.all} frames · ${counts.pick} picked · ${counts.rej} rejected`} back={home} />
<div class="chips">
  {#each FILTERS as [k, t] (k)}
    <Chip on={filter === k} onclick={() => (filter = k)}>{t} {counts[k]}</Chip>
  {/each}
</div>
{#if sel.summary.note}<div class="note">{sel.summary.note}</div>{/if}
<main>
  {#each places as g (g.place + g.frames[0].id)}
    <div class="caps place">{g.place} · {g.frames.length}</div>
    <div class="grid">
      {#each g.frames as f (f.id)}
        <button class={["cell", f.flag === 1 && "pick", f.flag === -1 && "rej"]} onclick={() => open(f)}>
          <Pic frame={f} size="s" fit />
          <span class="marks">
            {#if f.stars}<span class="stars">{"★".repeat(f.stars)}</span>{/if}
            {#if f.group !== null}<span class="grp">≈{f.group}</span>{/if}
          </span>
          {#if f.flag === -1}<span class="x">✕</span>{/if}
          {#if f.edit_state === "pending"}<span class="wait" title="the agent renders it from the RAF"></span>{:else if f.edit}<span class="ed" title="edited"></span>{/if}
        </button>
      {/each}
    </div>
  {:else}
    <div class="empty">No frames here.</div>
  {/each}
  <div class="keys">Keys in the viewer: ← → move · P pick · X reject · U clear · 0–5 stars · E edit · Esc close</div>
</main>

<style>
  .chips { display: flex; gap: 6px; padding: 10px 12px 4px; overflow-x: auto; scrollbar-width: none; }
  .chips::-webkit-scrollbar { display: none; }
  .note { color: var(--dim); font-size: 13px; padding: 2px 14px 0; }
  main { padding: 6px 10px calc(env(safe-area-inset-bottom) + 20px); max-width: 1400px; margin: 0 auto; }
  .place { margin: 14px 2px 6px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 4px; }
  @media (min-width: 900px) { .grid { grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: 6px; } }
  .cell { position: relative; aspect-ratio: 4 / 5; background: var(--panel); overflow: hidden; border-radius: 4px; border: 0; padding: 0; display: block; }
  .cell.rej :global(img) { opacity: .3; }
  .cell.pick { box-shadow: inset 0 0 0 2px var(--pick); }
  .cell.pick::after { content: ""; position: absolute; inset: 0; box-shadow: inset 0 0 0 2px var(--pick); border-radius: 4px; pointer-events: none; }
  .marks { position: absolute; left: 5px; right: 5px; bottom: 3px; display: flex; justify-content: space-between; font-size: 11px; text-shadow: 0 0 3px #000; pointer-events: none; }
  .stars { color: var(--star); }
  .grp { color: var(--group); margin-left: auto; }
  .x { position: absolute; top: 3px; left: 6px; color: var(--rej); font-size: 13px; text-shadow: 0 0 3px #000; }
  .ed, .wait { position: absolute; top: 6px; right: 6px; width: 7px; height: 7px; border-radius: 50%; background: var(--acc); box-shadow: 0 0 2px #000; }
  .wait { background: none; box-shadow: 0 0 0 2px var(--acc); }
  .empty { color: var(--dim); text-align: center; padding: 40px 0; }
  .keys { color: var(--dim); font-size: 12px; text-align: center; padding-top: 18px; }
  @media (hover: none) { .keys { display: none; } }
</style>
