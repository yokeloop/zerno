<script lang="ts">
  // The grid: rows() with a set of targets for the width of the window. The hour and the name
  // of a scene stand under the photo it begins with, so a scene does not break the rows.
  import { day, rows, src, type Shot } from "../lib.ts";
  let { shots, open, dated = false }: { shots: Shot[]; open: (n: number) => void; dated?: boolean } = $props();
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
    <div class="row" style:--sum={sum(row)}>
      {#each row as p (p.n)}
        <figure style:--q={q(p)}>
          <button data-n={p.n} onclick={() => open(p.n)}><img src={src("s", p)} srcset="{src('s', p)} 640w, {src('m', p)} 2048w" sizes="{px(p, row)}px" loading="lazy" decoding="async" alt="Фотография {p.n + 1}, {day(p.date)}" /></button>
          {#if p.n === p.from}<figcaption><span>{dated ? `${day(p.date)}, ` : ""}{p.time}</span> {p.title}</figcaption>{/if}
        </figure>
      {/each}
    </div>
  {/each}
</div>

<style>
  .rows { display: grid; gap: 4px; }
  .row { display: flex; align-items: flex-start; gap: 4px; max-width: calc(var(--sum) * 92svh); }
  figure { flex: calc(var(--q) * 100) 1 0; min-width: 0; margin: 0; }
  button { display: block; width: 100%; aspect-ratio: var(--q); padding: 0; border: 0; background: #0d0d0d; cursor: zoom-in; }
  img { display: block; width: 100%; height: 100%; object-fit: cover; }
  figcaption { padding: 5px 4px 10px; font-size: 14px; line-height: 1.3; }
  figcaption span { color: var(--dim); }
  @media (max-width: 599px) { .row { max-width: none; } }
  @media (min-width: 900px) { .rows, .row { gap: 6px; } figcaption { padding: 6px 2px 12px; } }
</style>
