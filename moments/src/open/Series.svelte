<script lang="ts">
  import { flushSync } from "svelte";
  import Rows from "../ui/Rows.svelte";
  import Viewer from "../Viewer.svelte";
  import Strip from "./Strip.svelte";
  import { WIDE, when, type Home, type Open } from "./lib.ts";
  import type { Shot } from "../lib.ts";
  let { slug, home }: { slug: string; home: Home } = $props();
  // svelte-ignore state_referenced_locally
  let open = $state.raw<Open>(), failed = $state(false), at = $state<number | null>(null);
  fetch(`/${slug}/album.json`).then(async (r) => { if (!r.ok) throw new Error(String(r.status)); open = await r.json(); document.title = `${open!.title} – ${home.name}`; }).catch(() => (failed = true));

  const shots = $derived<Shot[]>((open?.photos ?? []).map((p, n, all) => ({ ...p, n, date: p.taken.slice(0, 10), time: "", from: 0, to: all.length - 1 })));
  // a wide frame stands alone over the whole width, what is between two of them is a grid
  const parts = $derived.by(() => {
    const out: { wide: boolean; shots: Shot[] }[] = [];
    for (const s of shots) {
      const wide = s.w / s.h >= WIDE, last = out.at(-1);
      if (last && !wide && !last.wide) last.shots.push(s);
      else out.push({ wide, shots: [s] });
    }
    return out;
  });
  const next = $derived.by(() => { const i = home.series.findIndex((s) => s.slug === slug); return home.series.length > 1 ? home.series[(i + 1) % home.series.length] : undefined; });

  const thumb = (n: number) => document.querySelector<HTMLElement>(`[data-n="${n}"]`);
  function show(n: number) { flushSync(() => (at = n)); history.scrollRestoration = "manual"; history.pushState({ photo: true }, ""); }
  function closed() {
    if (at === null) return;
    const n = at;
    history.scrollRestoration = "auto";
    at = null;
    const t = thumb(n)?.getBoundingClientRect();
    if (t && (t.top < 0 || t.bottom > innerHeight)) thumb(n)!.scrollIntoView({ block: "center", behavior: "instant" });
  }
  const close = () => (history.state?.photo ? history.back() : closed());
</script>

<svelte:window onpopstate={closed} />

{#if open}
  <header>
    <a class="home" href="/">{home.name}</a>
    <h1>{open.title}</h1>
    <div><p>{open.lead}</p><p class="dim">{open.place}<br />{when(open.from, open.to)}</p></div>
  </header>
  <main>{#each parts as g (g.shots[0].n)}<div class={{ wide: g.wide }}><Rows shots={g.shots} open={show} alone={g.wide} english /></div>{/each}</main>
  {#if next}
    <footer>
      <a class="next" href="/{next.slug}"><span>Next series</span><h2>{next.title}</h2></a>
      <Strip slug={next.slug} photos={next.strip} title={next.title} />
      <p><a href="/">All series</a><a href={home.instagram} rel="me noopener" target="_blank">Instagram</a></p>
    </footer>
  {/if}
  {#if at !== null}<Viewer {shots} bind:at {close} english />{/if}
{:else if failed}<p class="wait">There is no such series. <a href="/">All series</a></p>{/if}

<style>
  .home { display: inline-flex; align-items: center; min-height: 48px; text-decoration: none; font-weight: 600; }
  header { display: grid; gap: 6px 48px; padding: calc(env(safe-area-inset-top) + 8px) var(--side) 28px; }
  h1 { padding-top: 40px; font-size: clamp(44px, 8vw, 120px); line-height: .95; letter-spacing: -.045em; }
  header div { display: grid; gap: 10px; padding-top: 18px; max-width: 34em; }
  .dim { color: var(--dim); font-size: 16px; }
  main { display: grid; gap: 4px; padding: 0 4px; }
  .wide { margin: 0 -4px; }
  .wide :global(.row) { max-width: none; }
  footer { display: grid; min-width: 0; padding: 72px 0 calc(env(safe-area-inset-bottom) + 24px); }
  .next { padding: 0 var(--side) 14px; text-decoration: none; }
  .next span { color: var(--dim); }
  h2 { font-size: clamp(32px, 4.4vw, 64px); line-height: 1.05; letter-spacing: -.035em; }
  footer p { display: flex; gap: 28px; padding: 28px var(--side) 0; }
  footer p a { display: inline-flex; align-items: center; min-height: 44px; text-underline-offset: 4px; text-decoration-color: #5c5c5c; }
  .wait { min-height: 100dvh; display: flex; gap: .5em; align-items: center; justify-content: center; color: var(--dim); }
  @media (min-width: 900px) {
    header { padding-bottom: 48px; }
    header div { grid-template-columns: minmax(0, 1fr) auto; gap: 48px; max-width: none; align-items: end; }
    header div p:first-child { max-width: 34em; }
    main { gap: 6px; padding: 0 var(--side); }
    .wide { margin: 24px calc(var(--side) * -1); }
    .wide:first-child { margin-top: 0; }
    .wide + .wide { margin-top: -18px; }
    footer { padding-top: 120px; }
  }
</style>
