<script lang="ts">
  // The photos for Pinterest by the day: the feeds of the open page give them out, Pinterest makes the pins itself.
  import { ask } from "./lib/api.svelte";
  import { bangkokNow, dayName } from "./lib/posts.svelte";
  interface Pin { key: string; slug: string; photo: string; file: string; title: string; text: string; day: string }
  let boards = $state.raw<{ slug: string; title: string; items: Pin[] }[] | null>(null), error = $state("");
  ask("/api/pins").then(async (r) => (r.ok ? (boards = (await r.json()).boards) : (error = "The site does not answer")), () => (error = "The site does not answer"));
  const OPEN = "https://helios-m42.x9b.dev", today = bangkokNow()[0];
  let only = $state("");
  const all = $derived((boards ?? []).flatMap((b) => b.items.map((p) => ({ ...p, board: b.title, at: b.slug }))));
  const days = $derived.by(() => {
    const m = new Map<string, typeof all>();
    for (const p of all) if (!only || p.at === only) m.set(p.day, [...(m.get(p.day) ?? []), p]);
    return [...m].sort((a, b) => a[0].localeCompare(b[0]));
  });
  const ahead = $derived(days.filter(([d]) => d >= today)), past = $derived(days.filter(([d]) => d < today).reverse());
  const given = $derived(all.filter((p) => p.day <= today).length);
</script>

{#snippet list(l: typeof days, first: boolean)}
  {#each l as [day, pins], i (day)}
    <details open={first && i < 2}>
      <summary><b>{day === today ? "Today" : dayName(day)}</b><span>{pins.length} photos</span></summary>
      {#each pins as p (p.key)}
        <a class="row" href={`${OPEN}/${p.slug}?photo=${p.photo}`} target="_blank" rel="noreferrer">
          <img src={`${OPEN}/${p.slug}/s/${p.file}`} alt="" loading="lazy" />
          <span><b>{p.title}</b><i>{p.board}</i><i>{p.text}</i></span>
        </a>
      {/each}
    </details>
  {/each}
{/snippet}

<main>
  <p class="lead">Pinterest reads a feed for every board and makes the pins itself, within a day. It does not say where a pin is: a photo here leads to its place on the open page.{#if all.length}{" "}{given} of {all.length} photos are given out, the last on {dayName(all.map((p) => p.day).sort().at(-1)!)}.{/if}</p>
  {#if error}<p class="err">{error}</p>{/if}
  {#if boards}
    <label>Board<select bind:value={only}><option value="">All boards</option>{#each boards as b (b.slug)}<option value={b.slug}>{b.title}, {b.items.length} photos</option>{/each}</select></label>
    {#if only}<p class="feed">Its feed: {OPEN}/pins/{only}.xml</p>{/if}
    <div class="two"><section>{@render list(ahead, true)}</section>{#if past.length}<section><h2>Given out</h2>{@render list(past, false)}</section>{/if}</div>
  {/if}
</main>

<style>
  main { padding: 0 14px 24px; }
  @media (min-width: 900px) { main { padding: 0 24px 24px; } .two, .lead { max-width: 760px; } }
  @media (min-width: 1300px) { .two { max-width: 1500px; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 40px; align-items: start; } }
  .lead { font-size: 13px; line-height: 1.5; color: var(--dim); margin: 6px 4px 14px; }
  .feed { font-size: 13px; color: var(--dim); margin: 8px 4px; overflow-wrap: anywhere; user-select: all; }
  .err { color: var(--rej); }
  label { display: flex; align-items: center; gap: 10px; font-size: 13px; color: var(--dim); margin: 0 4px 10px; }
  select { flex: 1; min-width: 0; max-width: 420px; height: 48px; border-radius: 10px; border: 1px solid #333; background: #000; color: var(--fg); font: 400 16px var(--font); padding: 0 12px; color-scheme: dark; }
  details { border-top: 1px solid var(--hair); }
  summary { min-height: 48px; display: flex; align-items: center; justify-content: space-between; padding: 0 4px; cursor: pointer; font-size: 15px; }
  summary span, i { font-style: normal; font-size: 13px; color: var(--dim); line-height: 1.4; }
  .row { display: flex; gap: 12px; padding: 8px 0; align-items: flex-start; }
  .row img { flex: none; width: 72px; height: 90px; object-fit: cover; background: var(--raised); }
  .row span { min-width: 0; display: flex; flex-direction: column; gap: 3px; }
  .row b { font-size: 15px; font-weight: 500; }
  h2 { font-size: 13px; color: var(--dim); font-weight: 600; margin: 8px 4px; }
</style>
