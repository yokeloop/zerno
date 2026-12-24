<script lang="ts">
  // The grid: rows() with a set of targets for the width of the window. Nothing but photos and
  // the same narrow gap on every side of them (photographer, 2026-12-24).
  import { day, rows, src, type Shot } from "../lib.ts";
  let { shots, open, alone = false, english = false }: { shots: Shot[]; open: (n: number) => void; alone?: boolean; english?: boolean } = $props();
  let width = $state(innerWidth);
  const targets = $derived(width < 600 ? [1.4, 2] : width < 1000 ? [1.9, 2.9] : [2.7, 4]);
  const q = (p: Shot) => p.w / p.h, sum = (row: Shot[]) => row.reduce((a, p) => a + q(p), 0);
  // what the photo takes on the screen, for the browser to choose the copy by
  const px = (p: Shot, row: Shot[]) => Math.round(((width < 900 ? width : width - 32) * q(p)) / sum(row));
</script>

<svelte:window bind:innerWidth={width} />

<div class="rows">
  {#each rows(shots, targets) as row (row[0].n)}
    <!-- a row of one upright photo stays inside the window -->
    <div class="row" style:--sum={sum(row)} class:alone>
      {#each row as p (p.n)}
        <button style:--q={q(p)} data-n={p.n} onclick={() => open(p.n)}><img src={src("s", p)} srcset="{src('s', p)} 640w, {src('m', p)} 2048w" sizes="{px(p, row)}px" loading="lazy" decoding="async" alt={english ? `Photo ${p.n + 1}` : `Фотография ${p.n + 1}, ${day(p.date)}`} /></button>
      {/each}
    </div>
  {/each}
</div>

<style>
  .rows { display: grid; gap: 4px; }
  .row { display: flex; align-items: flex-start; gap: 4px; max-width: calc(var(--sum) * 92svh); }
  button { flex: calc(var(--q) * 100) 1 0; min-width: 0; aspect-ratio: var(--q); padding: 0; border: 0; background: #0d0d0d; cursor: zoom-in; }
  img { display: block; width: 100%; height: 100%; object-fit: cover; }
  @media (max-width: 599px) { .row { max-width: none; } }
  @media (min-width: 900px) { .rows, .row { gap: 6px; } }
</style>
