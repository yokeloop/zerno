<script lang="ts">
  // The post as Instagram will show it, and its cover in the profile's 3:4 grid among the
  // other posts of the plan and the ones already published.
  import { nn } from "../../src/site/compose";
  import { pub, shown, srcOf, type Series, type SeriesPost } from "./lib/posts.svelte";
  import InstaPost from "./ui/InstaPost.svelte";
  import Segmented from "./ui/Segmented.svelte";
  import TopBar from "./ui/TopBar.svelte";
  let { series, post, go }: { series: Series; post: SeriesPost; go: (to: string) => void } = $props();
  let view = $state<"post" | "profile">("post");
  const p = $derived(shown(series.slug, post));
  const grid = $derived([
    ...(pub.series ?? []).flatMap((s) => s.posts.filter((x) => x.state !== "published").map((x) => ({ x: shown(s.slug, x), s })))
      .map(({ x, s }) => ({ key: `${s.slug}/${x.n}`, date: `${x.plan} ${x.time}`, src: srcOf(x.frames[0], "s"), label: nn(x.n), here: s.slug === series.slug && x.n === p.n }))
      .sort((a, b) => (a.date < b.date ? 1 : -1)),
    ...pub.published.map((x) => ({ key: x.number, date: x.date, src: `/img/p${x.number}-s.jpg`, label: "", here: false })),
  ].slice(0, 21));
</script>

<TopBar title="Preview" back={() => go(`/albums/${series.slug}/${p.n}`)}>
  {#snippet actions()}<Segmented options={[{ key: "post", label: "Post" }, { key: "profile", label: "Profile" }]} bind:value={view} />{/snippet}
</TopBar>
<main>
  {#if view === "post"}
    <InstaPost title={series.title} post={p} />
    <p>Nothing is sent from here.</p>
  {:else}
    <div class="grid">
      {#each grid as g (g.key)}<div class={[g.here && "here"]}><img src={g.src} alt="" loading="lazy" /><span>{g.label}</span></div>{/each}
    </div>
    <p>The profile crops each cover to 3:4.</p>
  {/if}
</main>

<style>
  main { max-width: 470px; margin: 0 auto; background: #0c0f14; min-height: calc(100dvh - 60px); }
  p { font-size: 12px; color: #7c808a; padding: 4px 14px 24px; margin: 0; }
  .grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 2px; margin-bottom: 12px; }
  .grid div { position: relative; aspect-ratio: 3 / 4; background: #1c2028; overflow: hidden; }
  .grid img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .grid span { position: absolute; left: 6px; bottom: 5px; font-size: 11px; font-weight: 600; text-shadow: 0 1px 2px #000; }
  .grid .here::after { content: ""; position: absolute; inset: 0; border: 3px solid var(--acc); }
</style>
