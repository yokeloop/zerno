<script lang="ts">
  // SelectionCard: a selection in the library. Three frames, the title, the counts and a bar
  // of how much is decided: green picked, red rejected.
  import { stageNote, stageOf } from "../lib/stage";
  import Pic from "../lib/Pic.svelte";
  import type { Frame, Summary } from "../lib/types";
  let { s, onclick }: { s: Summary; onclick: () => void } = $props();
  const covers = $derived((s.covers ?? []) as Frame[]);
  const pct = (n: number) => (s.frames ? (n / s.frames) * 100 : 0);
</script>

<button class="card" {onclick}>
  <div class="mosaic">
    {#each [0, 1, 2] as i}<div class="m">{#if covers[i]}<Pic frame={covers[i]} size={i ? "s" : "m"} fit />{/if}</div>{/each}
  </div>
  <div class="body">
    <div class="top"><b>{s.title}</b><span class={["stage", stageOf(s)]}>{stageNote(s)}</span></div>
    <div class="meta">{s.frames} frames · {s.picked} picked · {s.rejected} rejected</div>
    {#if s.note}<div class="note">{s.note}</div>{/if}
    <div class="bar"><span class="p" style:width="{pct(s.picked)}%"></span><span class="r" style:width="{pct(s.rejected)}%"></span></div>
  </div>
</button>

<style>
  .card { display: block; width: 100%; text-align: left; background: var(--panel); border: 0; border-radius: var(--r14); overflow: hidden; padding: 0; }
  .mosaic { display: grid; grid-template-columns: 2fr 1fr; grid-template-rows: repeat(2, minmax(0, 1fr)); gap: 2px; aspect-ratio: 16 / 9; overflow: hidden; }
  .m { background: var(--raised); overflow: hidden; min-height: 0; }
  .m:first-child { grid-row: 1 / 3; }
  .body { padding: 10px 12px 12px; }
  .top { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
  .stage { flex: none; font-size: 12px; color: var(--dim); } .stage.ready { color: var(--acc); } .stage.posts { color: var(--pick); } .stage.published { color: var(--group); }
  b { font-weight: 600; font-size: 15px; }
  .meta { color: var(--dim); font-size: 12px; margin-top: 2px; }
  .note { color: var(--dim); font-size: 12px; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .bar { display: flex; height: 3px; border-radius: 2px; background: var(--raised); margin-top: 8px; overflow: hidden; }
  .p { background: var(--pick); }
  .r { background: var(--rej); }
</style>
