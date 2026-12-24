<script lang="ts">
  import Links from "./Links.svelte";
  import Strip from "./Strip.svelte";
  import { pic, when, type Home } from "./lib.ts";
  let { home }: { home: Home } = $props();
</script>

<header>
  {#if home.wide}<a href="/{home.wide.slug}" aria-label="Open the series"><img src={pic(home.wide.slug, "m", home.wide.photo)} width={home.wide.photo.w} height={home.wide.photo.h} alt="" fetchpriority="high" /></a>{/if}
  <div class="who">
    <h1>{home.name}</h1>
    <div>{#each home.about as p, i (i)}<p class:lead={!i}>{p}</p>{/each}<Links links={home.links} /></div>
  </div>
</header>

<main>
  {#if home.latest.length}
    <!-- who comes from a post finds it here by its cover, the newest first, and lands in its chapter -->
    <section>
      <div class="name"><h2>Latest on Instagram</h2></div>
      <div class="latest">
        {#each home.latest as p, i (`${p.slug}/${p.n}`)}
          <a href="/{p.slug}#{p.n}"><img src={pic(p.slug, "s", p.cover)} alt="" loading={i < 6 ? "eager" : "lazy"} /><b>{p.name}</b><span>{p.title}</span></a>
        {/each}
      </div>
    </section>
  {/if}
  {#each home.series as s (s.slug)}
    <section>
      <a class="name" href="/{s.slug}"><h2>{s.title}</h2><p>{s.place}<span>{when(s.from, s.to)}</span></p></a>
      <Strip slug={s.slug} photos={s.strip} title="{s.title}, {s.count} photos" />
    </section>
  {/each}
</main>
<footer><Links links={home.links} /></footer>

<style>
  header img { display: block; width: 100%; height: auto; }
  .who { display: grid; gap: 18px; padding: 28px var(--side) 56px; }
  h1 { font-size: clamp(46px, 9vw, 132px); line-height: .95; letter-spacing: -.045em; }
  .who > div { display: grid; gap: 12px; max-width: 34em; }
  .who p { color: var(--dim); }
  .who .lead { color: var(--fg); font-size: 21px; line-height: 1.35; }
  main { display: grid; gap: 48px; }
  main > section { min-width: 0; }
  .name { display: block; padding: 0 var(--side) 12px; text-decoration: none; }
  h2 { font-size: clamp(28px, 3.2vw, 46px); line-height: 1.1; letter-spacing: -.03em; }
  .name p { color: var(--dim); font-size: 16px; }
  .name span { display: block; color: #8c8c8c; }
  .latest { display: flex; gap: 12px; overflow-x: auto; scrollbar-width: none; padding: 0 var(--side); }
  .latest a { flex: 0 0 148px; min-width: 0; text-decoration: none; }
  .latest img { display: block; width: 100%; aspect-ratio: 4 / 5; object-fit: cover; margin-bottom: 8px; background: #0d0d0d; }
  .latest b, .latest span { display: block; font-size: 15px; line-height: 1.3; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .latest b { font-weight: 500; }
  .latest span { color: var(--dim); }
  footer { padding: 72px var(--side) calc(env(safe-area-inset-bottom) + 40px); }
  @media (min-width: 900px) {
    .who { grid-template-columns: minmax(0, 1fr) minmax(0, 32em); align-items: start; gap: 48px; padding: 40px var(--side) 96px; }
    main { gap: 80px; }
    .name { display: flex; align-items: baseline; justify-content: space-between; gap: 32px; padding-bottom: 16px; }
    .name span { display: inline; padding-left: 14px; }
    .latest a { flex-basis: 190px; }
    footer { padding: 120px var(--side) 56px; }
  }
</style>
