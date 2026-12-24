<script lang="ts">
  // One album. The template named in album.json lays the photos out; the viewer is the same for all.
  import { flushSync } from "svelte";
  import { here, type Album, type Shot } from "./lib.ts";
  import Days from "./templates/Days.svelte";
  import Viewer from "./Viewer.svelte";

  const templates = { days: Days };
  let album = $state.raw<Album>(), failed = $state(false), at = $state<number | null>(null);
  let shots = $state.raw<Shot[]>([]);
  const Template = $derived(templates[(album?.template ?? "days") as keyof typeof templates] ?? Days);

  async function load() {
    const r = await fetch(`${here}/album.json`);
    if (r.status === 401) return location.reload();
    if (!r.ok) throw new Error(String(r.status));
    const a: Album = await r.json();
    let n = 0;
    shots = a.chapters.flatMap((c) => c.days.flatMap((d) => d.scenes.flatMap((s) => {
      const from = n, to = n + s.photos.length - 1;
      return s.photos.map((p) => ({ ...p, n: n++, date: d.date, time: p.taken.slice(11, 16), title: s.title, from, to }));
    })));
    document.title = a.title;
    album = a;
  }
  load().catch((e) => { console.error(e); failed = true; });

  const thumb = (n: number) => document.querySelector<HTMLElement>(`[data-n="${n}"]`);
  /** The photo grows out of its place in the grid and goes back into it, where the browser can. */
  function morph(n: number, change: () => void): Promise<void> {
    const from = thumb(n);
    if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches || !from) return Promise.resolve(flushSync(change));
    const opening = at === null;
    if (opening) from.style.viewTransitionName = "photo";
    const t = document.startViewTransition(() => {
      from.style.viewTransitionName = "";
      flushSync(change);
      if (!opening) from.style.viewTransitionName = "photo";
    });
    t.finished.finally(() => (from.style.viewTransitionName = ""));
    return t.updateCallbackDone;
  }
  /** The grid under the photo goes along with it, so it closes into its own place there. */
  function follow(n: number) {
    const t = thumb(n)?.getBoundingClientRect();
    // the bar of the days covers the first pixels
    if (t && (t.top < 64 || t.bottom > innerHeight)) thumb(n)!.scrollIntoView({ block: "center", behavior: "instant" });
  }
  $effect(() => {
    if (at === null) return;
    // once the swiping rests, and before the photo is closed: the small pictures there have time to load
    const n = at, wait = setTimeout(() => follow(n), 250);
    return () => clearTimeout(wait);
  });
  function open(n: number) {
    morph(n, () => (at = n));
    // «Back» would put the grid where it stood when the photo was opened
    history.scrollRestoration = "manual";
    history.pushState({ photo: true }, "");
  }
  function closed() {
    if (at === null) return;
    const n = at;
    history.scrollRestoration = "auto";
    follow(n);
    morph(n, () => (at = null)).then(() => thumb(n)?.focus({ preventScroll: true }));
  }
  // Back on a phone closes the photo, not the album
  const close = () => (history.state?.photo ? history.back() : closed());
</script>

<svelte:window onpopstate={closed} />

{#if album}
  <Template {album} {shots} {open} />
  {#if at !== null}<Viewer {shots} bind:at {close} />{/if}
{:else}
  <p class="wait">{failed ? "Альбом не загрузился. Обновите страницу." : "Загружаю фотографии…"}</p>
{/if}

<style>
  .wait { min-height: 100dvh; display: grid; place-items: center; color: var(--dim); }
  :global(::view-transition-group(photo)) { animation-duration: .28s; animation-timing-function: cubic-bezier(.2, .7, .2, 1); }
  :global(::view-transition-old(root)), :global(::view-transition-new(root)) { animation-duration: .2s; }
</style>
