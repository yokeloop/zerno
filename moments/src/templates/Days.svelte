<script lang="ts">
  // The template «По дням»: places as chapters, each day one unbroken grid over the whole
  // width, its scenes named under their first photos. The photos take the room, not the words.
  import { plural, short, span, src, weekday, type Album, type Shot } from "../lib.ts";
  import Downloads from "../ui/Downloads.svelte";
  import Rows from "../ui/Rows.svelte";

  let { album, shots, open }: { album: Album; shots: Shot[]; open: (n: number) => void } = $props();
  // neighbouring days of three photos or fewer share a grid
  const FEW = 3;
  const chapters = $derived.by(() => {
    let n = 0;
    return album.chapters.map((c, k) => {
      const groups: { id: string; days: string[]; few: boolean; shots: Shot[] }[] = [];
      for (const d of c.days) {
        const own = shots.slice(n, (n += d.scenes.reduce((a, s) => a + s.photos.length, 0))), few = own.length <= FEW, last = groups.at(-1);
        if (few && last?.few) (last.days.push(d.date), last.shots.push(...own));
        else groups.push({ id: `d${k + 1}-${groups.length + 1}`, days: [d.date], few, shots: own });
      }
      const label = (g: (typeof groups)[number], i: number) => {
        const [a, z] = [g.days[0], g.days.at(-1)!], before = groups[i - 1]?.days.at(-1);
        const name = before?.slice(0, 7) === z.slice(0, 7) ? String(Number(z.slice(8))) : short(z);
        return a === z ? name : a.slice(0, 7) === z.slice(0, 7) ? `${Number(a.slice(8))}–${name}` : `${short(a)} – ${name}`;
      };
      return { ...c, from: c.days[0].date, to: c.days.at(-1)!.date, groups: groups.map((g, i) => ({ ...g, label: label(g, i) })) };
    });
  });

  // the day on the screen is marked in the line of days
  let now = $state(""), bar: HTMLElement, asked = false;
  function mark() {
    asked = false;
    let cur = "";
    for (const d of document.querySelectorAll<HTMLElement>("[data-day]")) if (d.getBoundingClientRect().top < innerHeight * 0.4) cur = d.id;
    if (cur === now) return;
    now = cur;
    const a = bar.querySelector<HTMLElement>(`[href="#${cur}"]`);
    bar.scrollTo({ left: a ? a.offsetLeft - bar.clientWidth / 2 + a.offsetWidth / 2 : 0, behavior: "instant" });
  }
  const scrolled = () => { if (!asked) { asked = true; requestAnimationFrame(mark); } };
  function jump(e: MouseEvent, id: string) {
    e.preventDefault();
    document.getElementById(id)?.scrollIntoView({ behavior: "instant" });
  }
</script>

<svelte:window onscroll={scrolled} />

<header>
  <div class={["cover", !album.cover && "plain"]}>
    {#if album.cover}<img src={src("m", album.cover)} alt="" />{/if}
    <h1>{album.title}</h1>
  </div>
  <div class="intro"><p>{album.lead ? `${album.lead} ` : ""}{plural(shots.length)}.</p><Downloads zips={album.zips} /></div>
</header>

<nav aria-label="Дни" bind:this={bar}>
  {#each chapters as c, i (i)}
    <b>{c.name}</b>
    {#each c.groups as d (d.id)}<a href="#{d.id}" title={span(d.days[0], d.days.at(-1)!)} aria-current={now === d.id ? "true" : undefined} onclick={(e) => jump(e, d.id)}>{d.label}</a>{/each}
  {/each}
</nav>

<main>
  {#each chapters as c, i (i)}
    <section>
      <div class={["place", !c.photo && "plain"]}>
        {#if c.photo}<img src={src("m", c.photo)} alt="" loading="lazy" />{/if}
        <div><h2>{c.name}</h2><p>{span(c.from, c.to)}</p></div>
      </div>
      {#each c.groups as d (d.id)}
        <article id={d.id} data-day>
          <h3>{span(d.days[0], d.days.at(-1)!)}{#if d.days.length === 1}{" "}<span>{weekday(d.days[0])}</span>{/if}</h3>
          <Rows shots={d.shots} {open} dated={d.days.length > 1} />
        </article>
      {/each}
    </section>
  {/each}
</main>

<footer><Downloads zips={album.zips} /><p>Фотограф: <a href="https://www.instagram.com/helios_m42/" rel="author noopener" target="_blank">@helios_m42</a></p></footer>

<style>
  .cover { position: relative; height: min(68svh, 760px); }
  .cover img, .place img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .cover::after { content: ""; position: absolute; inset: auto 0 0; height: 220px; background: linear-gradient(transparent, #000); }
  .cover.plain { height: auto; padding-top: 72px; }
  .cover.plain::after { display: none; }
  h1 { position: absolute; z-index: 1; inset: auto var(--side) 0; font-size: clamp(40px, 5.6vw, 80px); line-height: 1; letter-spacing: -.035em; }
  .plain h1 { position: static; padding: 0 var(--side); }
  .intro { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 18px 24px; padding: 14px var(--side) 24px; }
  .intro p { max-width: 460px; color: var(--dim); }

  nav { position: sticky; top: 0; z-index: 2; display: flex; align-items: center; padding: env(safe-area-inset-top) var(--side) 0; background: #000; border-block: 1px solid var(--hair); overflow-x: auto; scrollbar-width: none; font-size: 15px; white-space: nowrap; }
  nav > * { flex: none; }
  b { padding-right: 6px; font-weight: 600; }
  nav a + b { padding-left: 26px; }
  nav a { min-width: 44px; padding: 12px 8px 10px; border-bottom: 2px solid transparent; text-align: center; text-decoration: none; color: var(--dim); }
  nav a[aria-current] { color: var(--fg); border-color: var(--acc); }
  nav a:hover { color: var(--fg); }
  nav a:focus-visible { outline-offset: -2px; }

  main { padding: 0 4px; }
  section + section { margin-top: 32px; }
  .place { position: relative; height: min(46svh, 480px); margin: 0 -4px; }
  .place::after { content: ""; position: absolute; inset: 0; background: linear-gradient(#000, transparent 25%, transparent 50%, #000); }
  .place > div { position: absolute; z-index: 1; inset: auto var(--side) 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 18px; }
  .place p { color: #c4c4c4; }
  .place.plain { height: auto; padding: 24px var(--side) 0; }
  .place.plain::after { display: none; }
  .place.plain > div { position: static; }
  h2 { font-size: clamp(48px, 6.4vw, 92px); line-height: 1; letter-spacing: -.04em; }
  article { padding-top: 28px; scroll-margin-top: calc(env(safe-area-inset-top) + 28px); }
  h3 { padding: 0 calc(var(--side) - 4px) 10px; font-size: 22px; line-height: 1.2; letter-spacing: -.01em; }
  h3 span { color: #8c8c8c; font-weight: 400; }
  footer { display: flex; flex-direction: column; align-items: center; gap: 28px; padding: 40px var(--side) calc(env(safe-area-inset-bottom) + 32px); }
  footer p { color: var(--dim); font-size: 15px; }

  @media (min-width: 900px) {
    .cover { height: min(80svh, 860px); }
    .intro { padding: 20px var(--side) 28px; }
    main { padding: 0 var(--side); }
    .place { margin: 0 calc(var(--side) * -1); }
    section + section { margin-top: 48px; }
    article { padding-top: 40px; scroll-margin-top: 14px; }
    h3 { padding: 0 2px 12px; font-size: 26px; }
    footer { padding: 56px var(--side) 48px; }
  }
</style>
