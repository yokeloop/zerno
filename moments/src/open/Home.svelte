<script lang="ts">
  import Strip from "./Strip.svelte";
  import { pic, when, type Home } from "./lib.ts";
  let { home }: { home: Home } = $props();
</script>

<header>
  {#if home.wide}<a href="/{home.wide.slug}" aria-label="Open the series"><img src={pic(home.wide.slug, "m", home.wide.photo)} width={home.wide.photo.w} height={home.wide.photo.h} alt="" fetchpriority="high" /></a>{/if}
  <div class="who">
    <h1>{home.name}</h1>
    <div><p>{home.about}</p><a class="ig" href={home.instagram} rel="me noopener" target="_blank">Instagram</a></div>
  </div>
</header>

<main>
  {#each home.series as s (s.slug)}
    <section>
      <a class="name" href="/{s.slug}"><h2>{s.title}</h2><p>{s.place}<span>{when(s.from, s.to)}</span></p></a>
      <Strip slug={s.slug} photos={s.strip} title="{s.title}, {s.count} photos" />
    </section>
  {/each}
</main>

<style>
  header img { display: block; width: 100%; height: auto; }
  .who { display: grid; gap: 14px; padding: 28px var(--side) 56px; }
  h1 { font-size: clamp(46px, 9vw, 132px); line-height: .95; letter-spacing: -.045em; }
  .who p { max-width: 30em; color: var(--dim); }
  .ig { display: inline-flex; align-items: center; min-height: 44px; text-underline-offset: 4px; text-decoration-color: #5c5c5c; }
  main { display: grid; gap: 48px; padding-bottom: calc(env(safe-area-inset-bottom) + 64px); }
  main > section { min-width: 0; }
  .name { display: block; padding: 0 var(--side) 12px; text-decoration: none; }
  h2 { font-size: clamp(28px, 3.2vw, 46px); line-height: 1.1; letter-spacing: -.03em; }
  .name p { color: var(--dim); font-size: 16px; }
  .name span { display: block; color: #8c8c8c; }
  @media (min-width: 900px) {
    .who { grid-template-columns: minmax(0, 1fr) minmax(0, 26em); align-items: end; gap: 48px; padding: 40px var(--side) 96px; }
    main { gap: 80px; padding-bottom: 120px; }
    .name { display: flex; align-items: baseline; justify-content: space-between; gap: 32px; padding-bottom: 16px; }
    .name span { display: inline; padding-left: 14px; }
  }
</style>
