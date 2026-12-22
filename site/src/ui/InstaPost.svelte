<script lang="ts">
  // InstaPost: a post as Instagram's feed shows it. The frames swipe like there; the caption
  // is cut after its first line until "more". The place stands in the caption only: the
  // publisher sends no location tag, so the header has none either.
  import { countTags, firstLine, type SeriesPost } from "../../../src/site/compose";
  import { srcOf } from "../lib/posts.svelte";
  let { title, post }: { title: string; post: SeriesPost } = $props();

  let i = $state(0);
  let open = $state(false);
  let strip = $state<HTMLDivElement>();
  const n = $derived(post.frames.length);
  const day = $derived(new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(post.plan)));
  const step = (d: number) => strip?.scrollTo({ left: Math.max(0, Math.min(n - 1, i + d)) * strip.clientWidth, behavior: "smooth" });
</script>

<article class="ig">
  <header>
    <span class="ava" aria-hidden="true">h</span><b>helios_m42</b>
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg>
  </header>
  <div class="pic">
    <div class="strip" bind:this={strip} onscroll={(e) => (i = Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
      {#each post.frames as f, k (f.id)}<img src={srcOf(f, "m")} alt="Frame {k + 1} of {n}" loading={k < 2 ? "eager" : "lazy"} draggable="false" />{/each}
    </div>
    <span class="count">{i + 1}/{n}</span>
    {#if i > 0}<button class="arrow l" onclick={() => step(-1)} aria-label="Previous frame">‹</button>{/if}
    {#if i < n - 1}<button class="arrow r" onclick={() => step(1)} aria-label="Next frame">›</button>{/if}
  </div>
  <div class="dots">{#each post.frames as f, k (f.id)}<i class={[k === i && "on"]}></i>{/each}</div>
  <div class="acts">
    <svg width="25" height="25" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 7.6 4.2 4.2 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z" /></svg>
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 0 1-11.8 7L4 20l1-4.2A8 8 0 1 1 20 12z" /></svg>
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4l-3 3 3 3M4 7h12a4 4 0 0 1 4 4M17 20l3-3-3-3M20 17H8a4 4 0 0 1-4-4" /></svg>
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 3L10 14M21 3l-7 18-4-7-7-4 18-7z" /></svg>
    <svg class="save" width="23" height="23" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12v18l-6-5-6 5z" /></svg>
  </div>
  <div class="cap">
    <b>helios_m42</b> {firstLine(title, post.n, post.name)}{#if !open}<button class="more" onclick={() => (open = true)}>… more</button>{:else}
      {#each [post.caption.trim(), post.place.trim()].filter(Boolean) as t}<p>{t}</p>{/each}
      {#if countTags(post.tags.join(" "))}<p class="tags">{post.tags.join(" ")}</p>{/if}
    {/if}
    <div class="day">{day}</div>
  </div>
</article>

<style>
  .ig { background: #0c0f14; color: #f2f2f2; width: 100%; }
  header { display: flex; align-items: center; gap: 10px; padding: 8px 14px; font-size: 14px; }
  header svg { margin-left: auto; }
  b { font-weight: 600; }
  .ava { width: 34px; height: 34px; border-radius: 50%; background: #3a3f4a; font-weight: 600; display: flex; align-items: center; justify-content: center; }
  .pic { position: relative; aspect-ratio: 4 / 5; background: #000; }
  .strip { display: flex; height: 100%; overflow-x: auto; scroll-snap-type: x mandatory; scrollbar-width: none; }
  .strip::-webkit-scrollbar { display: none; }
  .strip img { flex: 0 0 100%; width: 100%; height: 100%; object-fit: cover; scroll-snap-align: start; scroll-snap-stop: always; }
  .count { position: absolute; right: 12px; top: 12px; padding: 4px 10px; border-radius: 13px; background: rgba(18, 18, 18, .7); font-size: 12px; font-weight: 500; }
  .arrow { position: absolute; top: calc(50% - 15px); width: 30px; height: 30px; border-radius: 50%; border: 0; background: rgba(240, 240, 240, .85); color: #111; font-size: 20px; line-height: 1; display: none; }
  .l { left: 10px; } .r { right: 10px; }
  @media (hover: hover) { .arrow { display: block; } }
  .acts { display: flex; align-items: center; gap: 15px; padding: 6px 14px 0; }
  .acts svg { fill: none; stroke: currentColor; stroke-width: 1.8; }
  .save { margin-left: auto; }
  .dots { display: flex; justify-content: center; gap: 4px; padding-top: 10px; }
  .dots i { width: 6px; height: 6px; border-radius: 3px; background: #5a5f6a; }
  .dots i.on { background: #4f8dff; }
  .cap { padding: 10px 14px 16px; font-size: 14px; line-height: 1.45; overflow-wrap: anywhere; }
  .cap p { margin: 1.45em 0 0; white-space: pre-line; }
  .cap .tags { color: #a8c7fa; }
  .more { border: 0; background: none; color: #a0a4ac; padding: 0 0 0 2px; }
  .day { font-size: 12px; color: #a0a4ac; margin-top: 8px; }
</style>
