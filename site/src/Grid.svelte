<script lang="ts">
  // A selection: frames 4:5 by place, filters on top. Picked frames have a green edge,
  // rejected ones are dimmed; a selection in the camera's format stands in even rows. An amber dot is an edit (a ring while the agent renders it).
  import Pic from "./lib/Pic.svelte";
  import { aspect } from "./lib/look";
  import type { Frame, Summary } from "./lib/types";
  import { stageNote, stageOf } from "./lib/stage";
  import Button from "./ui/Button.svelte";
  import Chip from "./ui/Chip.svelte";
  import TopBar from "./ui/TopBar.svelte";

  let { sel, shown, filter = $bindable(), open, home, finish }: { sel: { summary: Summary; frames: Frame[] }; shown: Frame[]; filter: string; open: (f: Frame) => void; home: () => void; finish: (done: boolean) => void } = $props();

  const counts = $derived({
    all: sel.frames.length,
    open: sel.frames.filter((f) => f.flag === 0).length,
    pick: sel.frames.filter((f) => f.flag === 1).length,
    rej: sel.frames.filter((f) => f.flag === -1).length,
    stars: sel.frames.filter((f) => f.stars > 0).length,
    edited: sel.frames.filter((f) => f.edit !== null).length,
  });
  const FILTERS: [keyof typeof counts, string][] = [["all", "All"], ["open", "Unmarked"], ["pick", "Picked"], ["rej", "Rejected"], ["stars", "★ 1+"], ["edited", "Edited"]];
  const original = $derived(sel.summary.format === "original");
  const stage = $derived(stageOf(sel.summary));
  // one run of frames in the agent's order; by place only when asked, a place then in one piece
  let grouped = $state(localStorage.getItem("grain-by-place") === "1");
  const places = $derived.by(() => {
    if (!grouped) return shown.length ? [{ place: "", frames: shown }] : [];
    const m = new Map<string, Frame[]>();
    for (const f of shown) m.set(f.place || "Place not set", [...(m.get(f.place || "Place not set") ?? []), f]);
    return [...m].map(([place, frames]) => ({ place, frames }));
  });
  const day = (f: Frame) => new Date(f.captured.slice(0, 10)).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
</script>

<TopBar title={sel.summary.title} sub={`${counts.all} frames · ${counts.pick} picked · ${counts.rej} rejected`} back={home}>
  {#snippet actions()}
    {#if stage === "posts" || stage === "published"}{#if sel.summary.page}<a class="state" href={sel.summary.page.url} target="_blank" rel="noreferrer">Open the page</a>{:else}<span class="state">{stageNote(sel.summary)}</span>{/if}
    {:else if stage === "ready"}<Button small onclick={() => finish(false)} title="Open the selection again">✓ Finished</Button>
    {:else}<Button small kind={counts.open === 0 ? "primary" : "secondary"} disabled={!counts.pick} onclick={() => finish(true)} title={original ? "Finished: the picked frames go into the album" : "Finished: the picked frames may become posts"}>Finish</Button>{/if}
  {/snippet}
</TopBar>
{#if stage === "ready"}<div class="ready"><b>{counts.pick} picked frames are ready for {original ? "the album" : "posts"}.</b> Tell the agent to make {original ? "it" : "them"}.{#if counts.open} {counts.open} are still unmarked and stay out.{/if}</div>{/if}
<div class="chips">
  {#each FILTERS as [k, t] (k)}
    <Chip on={filter === k} onclick={() => (filter = k)}>{t} {counts[k]}</Chip>
  {/each}
  <span class="gap"></span>
  <Chip on={grouped} onclick={() => ((grouped = !grouped), localStorage.setItem("grain-by-place", grouped ? "1" : "0"))}>By place</Chip>
</div>
{#if sel.summary.note}<div class="note">{sel.summary.note}</div>{/if}
<main>
  {#each places as g (g.place)}
    {#if g.place}<div class="caps place">{g.place} · {g.frames.length}</div>{/if}
    <div class={["grid", original && "rows"]}>
      {#each g.frames as f (f.id)}
        <button data-id={f.id} class={["cell", f.flag === 1 && "pick", f.flag === -1 && "rej"]} style:--q={original ? aspect(f, f.edit).toFixed(4) : undefined} onclick={() => open(f)}>
          <Pic frame={f} size="s" fit />
          <span class="cap">{f.place || "Place not set"}<br />{day(f)}</span>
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
  <div class="keys">Keys on a frame: ← → move · P pick · X reject · U clear · 0–5 stars · R crop · \ before · F only the frame · Esc back</div>
</main>

<style>
  .state { font-size: 13px; color: var(--pick); text-decoration: none; padding-right: 8px; white-space: nowrap; }
  .ready { margin: 10px 12px 0; padding: 10px 14px; border: 1px solid var(--acc); border-radius: 10px; font-size: 13px; color: var(--dim); } .ready b { color: var(--fg); font-weight: 500; }
  @media (min-width: 900px) { .ready { margin: 14px 24px 0; } }
  .chips { display: flex; gap: 6px; padding: 10px 12px 4px; overflow-x: auto; scrollbar-width: none; }
  .chips::-webkit-scrollbar { display: none; }
  .note { color: var(--dim); font-size: 13px; padding: 2px 14px 0; }
  main { padding: 6px 10px calc(env(safe-area-inset-bottom) + 20px); }
  .gap { flex: 1; }
  .cap { position: absolute; inset: auto 0 0; padding: 28px 8px 20px; background: linear-gradient(transparent, rgba(0, 0, 0, .8)); font-size: 12px; line-height: 1.35; text-align: left; opacity: 0; transition: opacity .12s; pointer-events: none; }
  @media (hover: hover) { .cell:hover .cap { opacity: 1; } }
  .place { margin: 14px 2px 6px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 4px; }
  @media (min-width: 900px) {
    .grid { grid-template-columns: repeat(auto-fill, minmax(clamp(150px, 9vw, 250px), 1fr)); gap: 6px; }
    .chips { padding: 12px 24px 4px; } .note { padding: 4px 24px 0; } main { padding: 10px 24px 24px; }
  }
  .rows { --row: 120px; display: flex; flex-wrap: wrap; }
  .rows::after { content: ""; flex: 1000 1 0; }
  .rows .cell { flex: var(--q) 1 calc(var(--q) * var(--row)); max-width: calc(var(--q) * var(--row) * 1.6); aspect-ratio: var(--q); }
  @media (min-width: 900px) { .rows { --row: clamp(170px, 11vw, 280px); } }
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
