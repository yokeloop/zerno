<script lang="ts">
  // One photo over the whole screen. Every photo has its place in a strip the browser itself
  // scrolls and snaps, so a swipe follows the finger; only the photo on the screen and its
  // neighbours carry a picture. On a wide screen the scene lies under it as a film strip.
  import { onMount } from "svelte";
  import { day, src, type Shot } from "./lib.ts";
  let { shots, at = $bindable(), close, english = false }: { shots: Shot[]; at: number | null; close: () => void; english?: boolean } = $props();
  // the family albums speak Russian and give the files away, the open series speak English and only show
  const say = $derived(english ? { photo: "Photo", of: "of", close: "Close", prev: "Previous", next: "Next" } : { photo: "Фотография", of: "из", close: "Закрыть", prev: "Предыдущая", next: "Следующая" });
  const dated = (d: string) => (english ? new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : day(d));

  let dialog: HTMLDialogElement, strip: HTMLElement, film = $state<HTMLElement>(), bare = $state(false);
  const p = $derived(shots[at ?? 0]), scene = $derived(shots.slice(p.from, p.to + 1));

  const place = () => strip.scrollTo({ left: (at ?? 0) * strip.clientWidth, behavior: "instant" });
  function go(n: number) {
    at = Math.max(0, Math.min(shots.length - 1, n));
    place();
  }
  function scrolled() {
    const n = Math.round(strip.scrollLeft / strip.clientWidth);
    if (at !== null && n !== at && shots[n]) at = n;
  }
  onMount(() => {
    dialog.showModal();
    document.documentElement.style.overflow = "hidden";
    // a turned phone or a resized window keeps the photo it showed
    const o = new ResizeObserver(place);
    o.observe(strip);
    place();
    return () => { o.disconnect(); document.documentElement.style.overflow = ""; };
  });
  $effect(() => {
    const t = film?.querySelector<HTMLElement>(`[data-f="${at}"]`);
    if (film && t) film.scrollTo({ left: t.offsetLeft - film.clientWidth / 2 + t.offsetWidth / 2, behavior: "instant" });
  });
  // A swipe up closes the photo: it comes along with the finger and flies into its place in the
  // grid from where it was let go. Sideways the browser scrolls the strip itself (touch-action),
  // and a picture enlarged with two fingers is moved about as usual.
  let up = $state(0), held = $state(false), zoomed = $state(false), from: { id: number; y: number; last: number; t: number; v: number } | null = null;
  function down(e: PointerEvent) {
    if (e.pointerType === "mouse" || zoomed) return;
    if (!e.isPrimary) return drop();
    from = { id: e.pointerId, y: e.clientY, last: e.clientY, t: e.timeStamp, v: 0 };
  }
  function move(e: PointerEvent) {
    if (!from || e.pointerId !== from.id) return;
    const dt = e.timeStamp - from.t;
    if (dt > 0) from.v = 0.6 * ((e.clientY - from.last) / dt) + 0.4 * from.v;
    from.last = e.clientY;
    from.t = e.timeStamp;
    held = true;
    up = Math.min(0, e.clientY - from.y);
  }
  function lift(e: PointerEvent) {
    if (!from || e.pointerId !== from.id) return;
    // a finger that stopped before it was lifted has no speed left
    const fast = e.timeStamp - from.t < 80 && from.v < -0.4;
    if (up < -96 || (up < -24 && fast)) { from = null; close(); }
    else drop();
  }
  function drop() {
    from = null;
    held = false;
    up = 0;
  }
  onMount(() => {
    const v = window.visualViewport, look = () => (zoomed = (v?.scale ?? 1) > 1.01);
    v?.addEventListener("resize", look);
    look();
    return () => v?.removeEventListener("resize", look);
  });
  function key(e: KeyboardEvent) {
    const n = at ?? 0, to = { ArrowLeft: n - 1, ArrowRight: n + 1, Home: 0, End: shots.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); go(to); }
  }
</script>

<svelte:window onkeydown={key} />

<dialog bind:this={dialog} class={{ bare, held }} style:--stay={Math.max(0, 1 + up / 160)} aria-label={say.photo} oncancel={(e) => { e.preventDefault(); close(); }}>
  <div class="top"><span>{p.n + 1} {say.of} {shots.length}</span><!-- svelte-ignore a11y_autofocus --><button class="icon" aria-label={say.close} autofocus onclick={close}><svg viewBox="0 0 24 24"><path d="M5 5l14 14M19 5L5 19" /></svg></button></div>
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class={{ strip: true, zoomed }} bind:this={strip} style:transform={up ? `translateY(${up}px)` : undefined} onpointerdown={down} onpointermove={move} onpointerup={lift} onpointercancel={drop} onscroll={scrolled} onclick={() => (bare = !bare)}>
    {#each shots as s (s.n)}
      <div>{#if Math.abs(s.n - (at ?? 0)) <= 2}<img class={{ now: s.n === at }} src={src("m", s)} width={s.w} height={s.h} decoding="async" alt={dated(s.date)} style:background-image={`url("${src("s", s)}")`} />{/if}</div>
    {/each}
  </div>
  <button class="icon prev" aria-label={say.prev} disabled={at === 0} onclick={() => go(p.n - 1)}><svg viewBox="0 0 24 24"><path d="M15 4l-8 8 8 8" /></svg></button>
  <button class="icon next" aria-label={say.next} disabled={at === shots.length - 1} onclick={() => go(p.n + 1)}><svg viewBox="0 0 24 24"><path d="M9 4l8 8-8 8" /></svg></button>
  <div class="low">
    <p>{dated(p.date)}{#if p.time}, <span>{p.time}</span>{/if}</p>
    <div class="film" bind:this={film}>
      {#each scene as s (s.n)}<button data-f={s.n} aria-label="{say.photo} {s.n + 1}" aria-current={s.n === at ? "true" : undefined} style:--q={s.w / s.h} onclick={() => go(s.n)}><img src={src("s", s)} alt="" loading="lazy" /></button>{/each}
    </div>
    {#if !english}<a href={src("full", p)} download={p.file}>Скачать</a>{/if}
  </div>
</dialog>

<style>
  dialog { display: grid; grid-template: 64px minmax(0, 1fr) 96px / minmax(0, 1fr); width: 100vw; height: 100dvh; max-width: none; max-height: none; margin: 0; padding: env(safe-area-inset-top) 0 env(safe-area-inset-bottom); border: 0; background: #000; color: var(--fg); overflow: hidden; }
  dialog::backdrop { background: #000; }
  .top { display: flex; align-items: center; justify-content: space-between; padding: 0 6px 0 16px; color: var(--dim); }
  .icon { display: grid; place-items: center; width: 48px; height: 48px; padding: 0; background: none; border: 0; color: var(--fg); cursor: pointer; }
  svg { width: 26px; height: 26px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
  .strip { grid-area: 2 / 1; display: flex; overflow: auto hidden; scroll-snap-type: x mandatory; scrollbar-width: none; overscroll-behavior: contain; touch-action: pan-x pinch-zoom; transition: transform .2s cubic-bezier(.2, .7, .2, 1); }
  .strip.zoomed { touch-action: auto; }
  .held .strip { transition: none; }
  .held:not(.bare) :is(.top, .low) { opacity: var(--stay); transition: none; }
  .strip > div { flex: 0 0 100%; display: grid; place-items: center; min-width: 0; height: 100%; scroll-snap-align: center; scroll-snap-stop: always; }
  .strip img { display: block; width: auto; height: auto; min-width: 0; min-height: 0; max-width: 100%; max-height: 100%; object-fit: contain; background: center / 100% 100% no-repeat; }
  .strip .now { view-transition-name: photo; }
  .prev, .next { display: none; }
  .low { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 0 16px 12px; font-size: 16px; line-height: 1.4; }
  .low p { font-weight: 500; }
  .low span { color: var(--dim); font-weight: 400; }
  .low a { display: flex; align-items: center; min-height: 44px; padding: 0 18px; border: 1px solid var(--line); border-radius: 12px; text-decoration: none; font-size: 15px; font-weight: 600; }
  .film { display: none; }
  .top, .low, .prev, .next { transition: opacity .15s; }
  .bare :is(.top, .low, .prev, .next):not(:focus-within):not(:focus-visible) { opacity: 0; pointer-events: none; }
  @media (min-width: 900px) and (min-height: 560px) {
    dialog { grid-template: 64px minmax(0, 1fr) 112px / 96px minmax(0, 1fr) 96px; }
    .top, .low { grid-column: 1 / -1; }
    .top { padding: 0 28px 0 40px; }
    .strip { grid-area: 2 / 2; }
    .prev, .next { display: grid; grid-row: 2; place-self: center; width: 64px; height: 120px; }
    .prev { grid-column: 1; } .next { grid-column: 3; }
    .prev svg, .next svg { width: 34px; height: 34px; }
    :is(.prev, .next):disabled { visibility: hidden; }
    .low { display: grid; grid-template-columns: 1fr minmax(0, auto) 1fr; gap: 32px; padding: 0 40px; font-size: 17px; }
    .low a { justify-self: end; }
    .film { display: flex; gap: 6px; max-width: 46vw; overflow-x: auto; scrollbar-width: none; }
    .film button { flex: none; padding: 0 0 6px; background: none; border: 0; border-bottom: 2px solid transparent; cursor: pointer; }
    .film button[aria-current] { border-color: var(--acc); }
    .film button:focus-visible { outline-offset: -2px; }
    .film img { display: block; height: 56px; width: calc(56px * var(--q)); object-fit: cover; opacity: .55; }
    .film :is([aria-current], :hover) img { opacity: 1; }
  }
  @media (max-height: 480px) { dialog { grid-template-rows: 0 minmax(0, 1fr) 0; } .top, .low { position: absolute; left: 0; right: 0; z-index: 1; height: 56px; } .low { bottom: 0; padding: 0 16px; } .top { top: 0; } }
</style>
