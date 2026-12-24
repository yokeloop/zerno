<script lang="ts" module>
  export interface Tile {
    key: string;
    name: string;
    sub?: string;
    title?: string;
    src: string | null;
    on?: boolean;
    count?: number;
    /** variants of the tile, the darkest first, and the one it shows */
    dots?: { n: number; at: number; pick: (i: number) => void };
    onclick: () => void;
  }
  export interface Shelf {
    name: string;
    tiles: Tile[];
    empty?: string;
  }
</script>

<script lang="ts">
  // Gallery: every group of tiles in one run, the names of the groups on top to jump to one.
  // Desktop: down the panel, headings in between. Phone: one strip sideways under the thumb.
  // `onseen` tells which groups are in sight, so only their tiles are drawn.
  import { untrack } from "svelte";
  import FilterTile from "./FilterTile.svelte";
  let { shelves, wide, onseen, at = "" }: { shelves: Shelf[]; wide: boolean; onseen: (names: string[]) => void; /** the group to open at */ at?: string } = $props();

  let run = $state<HTMLElement>(), nav = $state<HTMLElement>();
  let here = $state("");
  const names = $derived(shelves.map((s) => s.name).join("|"));
  const part = (n: string) => run?.querySelector<HTMLElement>(`[data-g="${CSS.escape(n)}"]`);

  function look() {
    if (!run) return;
    const r = run.getBoundingClientRect();
    const seen = [...run.querySelectorAll<HTMLElement>("[data-g]")].filter((e) => {
      const b = e.getBoundingClientRect();
      return wide ? b.bottom > r.top - 200 && b.top < r.bottom + 300 : b.right > r.left - 100 && b.left < r.right + 200;
    });
    const top = seen.find((e) => { const b = e.getBoundingClientRect(); return wide ? b.bottom > r.top + 40 : b.right > r.left + 40; });
    if (top && top.dataset.g !== here) {
      here = top.dataset.g!;
      const c = nav?.querySelector<HTMLElement>(`[data-c="${CSS.escape(here)}"]`);
      if (nav && c && !wide) nav.scrollTo({ left: c.offsetLeft - 40, behavior: "smooth" });
    }
    onseen(seen.map((e) => e.dataset.g!));
  }
  function jump(n: string, behavior: ScrollBehavior = "smooth") {
    const e = part(n);
    if (!run || !e) return;
    const r = run.getBoundingClientRect(), b = e.getBoundingClientRect();
    run.scrollBy(wide ? { top: b.top - r.top, behavior } : { left: b.left - r.left - 14, behavior });
  }
  let opened = false;
  $effect(() => {
    names;
    if (!run) return;
    wide;
    // look() writes what it reads: only the groups and the layout may start it again
    untrack(() => {
      if (!opened && at && part(at)) (jump(at, "instant"), (opened = true));
      look();
    });
  });
</script>

<div class={["gal", wide && "wide"]}>
  <div class="nav" bind:this={nav}>
    {#each shelves as s (s.name)}<button data-c={s.name} class={[here === s.name && "on"]} onclick={() => jump(s.name)}>{s.name}</button>{/each}
  </div>
  <div class="run" bind:this={run} onscroll={look}>
    {#each shelves as s (s.name)}
      <section data-g={s.name}>
        {#if wide}<h4>{s.name}</h4>{/if}
        {#if s.tiles.length}
          <div class="tiles">
            {#each s.tiles as t (t.key)}
              <FilterTile name={t.name} sub={t.sub} title={t.title} src={t.src} on={t.on} count={t.count} dots={t.dots} onclick={t.onclick} />
            {/each}
          </div>
        {:else}<p>{s.empty}</p>{/if}
      </section>
    {/each}
  </div>
</div>

<style>
  .gal { display: flex; flex-direction: column; min-height: 0; flex: 1; }
  .nav { position: relative; display: flex; gap: 2px; overflow-x: auto; scrollbar-width: none; flex: none; }
  .nav::-webkit-scrollbar { display: none; }
  .nav button { flex: none; height: 34px; padding: 0 11px; border: 0; background: none; border-radius: 10px; font-size: 13px; color: var(--dim); white-space: nowrap; }
  .nav .on { color: var(--fg); background: var(--raised); }
  .run { display: flex; gap: 22px; overflow-x: auto; scrollbar-width: none; padding: 8px 14px 4px; }
  .run::-webkit-scrollbar { display: none; }
  section { flex: none; }
  .tiles { display: flex; gap: 8px; --tile: 84px; }
  p { font-size: 13px; color: var(--dim); margin: 0; max-width: 220px; line-height: 1.45; }
  .gal:not(.wide) .nav { padding: 0 10px; }
  .gal:not(.wide) .nav button { height: 44px; padding: 0 14px; font-size: 15px; border-radius: 12px; }
  .gal:not(.wide) .tiles { --tile: 104px; gap: 10px; }
  .wide .nav { flex-wrap: wrap; padding-bottom: 8px; border-bottom: 1px solid var(--hair); }
  .wide .nav button { height: 28px; padding: 0 9px; font-size: 12px; border-radius: 8px; }
  .wide .run { flex-direction: column; gap: 18px; overflow: hidden auto; padding: 12px 2px 40vh; flex: 1; min-height: 0; }
  .wide .tiles { --tile: 100%; display: grid; grid-template-columns: repeat(auto-fill, minmax(82px, 1fr)); gap: 10px 8px; padding: 2px; }
  h4 { margin: 0 0 8px; font-size: 13px; font-weight: 600; }
</style>
