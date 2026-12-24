<script lang="ts">
  // The queue: the next post large, every planned day below it, then what is out already.
  import { nn } from "../../src/site/compose";
  import { bangkokNow, dayItems, dayName, overdue, pub, shown, srcOf } from "./lib/posts.svelte";
  import Calendar from "./ui/Calendar.svelte";
  import PostState from "./ui/PostState.svelte";
  let { go }: { go: (to: string) => void } = $props();
  const items = $derived(dayItems());
  const plan = $derived(
    items.filter((i) => i.slug).map((i) => {
      const s = pub.series!.find((x) => x.slug === i.slug)!;
      return { s, out: i.out, p: shown(s.slug, s.posts.find((x) => x.n === i.n)!) };
    }),
  );
  let day = $state(bangkokNow()[0]);
  // beside the plan there is room for the months ahead, as many as the height takes
  let w = $state(innerWidth), h = $state(innerHeight);
  const months = $derived(w < 1180 ? 1 : h >= 1150 ? 3 : 2);
  const next = $derived(plan.find((x) => x.p.state === "queued"));
  const note = (p: (typeof plan)[number]["p"]) =>
    p.off ? "The agent takes it off on its next run" : overdue(p) ? "Its time has passed: ask the agent whether it went out" : p.state === "queued" ? "In the bucket, the timer publishes it" : p.state === "approved" ? "Approved, tell the agent to queue it" : "Draft, only planned";
  // what is out: the posts on Instagram and the pages of their own, the newest first
  const past = $derived(
    [
      ...pub.published.map((x) => ({ key: x.number, date: x.date, title: x.title, href: x.permalink, src: `/img/p${x.number}-s.jpg`, note: x.permalink ? "Open on Instagram" : "" })),
      ...pub.pages.map((g) => ({ key: `page/${g.slug}`, date: g.date, title: g.title, href: g.url as string | null, src: g.covers[0] ? srcOf(g.covers[0], "s") : "", note: `${g.photos} photos · ${g.locked ? "page with a password" : "open page"}` })),
    ].sort((a, b) => b.date.localeCompare(a.date) || b.key.localeCompare(a.key)),
  );
  const parts = (d: string) => dayName(d).split(/[ ,]+/);
</script>

<svelte:window bind:innerWidth={w} bind:innerHeight={h} />

<main>
  <p class="lead">Bangkok time. Posts of the same time leave ten minutes apart.</p>
  <div class="two"><div class="plan">
  {#if next}
    <button class="next" onclick={() => go(`/albums/${next.s.slug}/${next.p.n}`)}>
      <img src={srcOf(next.p.frames[0], "s")} alt="" />
      <span><small>Next · {dayName(next.p.plan)}, {next.out}</small><b>{next.s.title} · {nn(next.p.n)}</b><i>{next.p.name} · {next.p.frames.length} frames · {next.p.tags.length} tags</i></span>
    </button>
  {/if}
  {#each plan as { s, p, out } (`${s.slug}/${p.n}`)}
    {const [wd, d, m] = $derived(parts(p.plan))}
    <button class="row" onclick={() => go(`/albums/${s.slug}/${p.n}`)}>
      <span class="date"><small>{wd}</small><b>{d}</b><small>{m}</small></span>
      <img src={srcOf(p.frames[0], "s")} alt="" />
      <span class="t"><b>{s.title} · {nn(p.n)}</b><i>{p.name}</i><i>{out} · {note(p)}</i></span>
      <PostState state={p.state} off={p.off} />
    </button>
  {:else}
    {#if pub.series}<p class="none">Nothing planned. Posts you approve in Albums come here with their day.</p>{/if}
  {/each}
  </div><div class="side">
  {#if pub.series}<Calendar {months} date={day} {items} today={bangkokNow()[0]} pick={(d) => (day = d)} open={(i) => (i.url ? window.open(i.url, "_blank", "noreferrer") : i.slug && go(`/albums/${i.slug}/${i.n}`))} />{/if}
  {#if past.length}<div>
    <h2>Published</h2>
    {#each past as x (x.key)}
      {const [wd, d, m] = $derived(parts(x.date))}
      <a class="row" href={x.href} target="_blank" rel="noreferrer">
        <span class="date"><small>{wd}</small><b>{d}</b><small>{m}</small></span>
        <img src={x.src} alt="" loading="lazy" />
        <span class="t"><b>{x.title}</b><i>{x.note}</i></span>
        <PostState state="published" />
      </a>
    {/each}
  </div>{/if}
  </div></div>
</main>

<style>
  main { padding: 0 14px 24px; }
  .two { display: flex; flex-direction: column; gap: 20px; }
  @media (min-width: 900px) { main { padding: 12px 24px 24px; } .two { max-width: 760px; } }
  @media (min-width: 1180px) { .two { max-width: 1500px; display: grid; grid-template-columns: minmax(0, 1fr) minmax(360px, 460px); gap: 40px; align-items: start; } }
  @media (min-width: 1900px) { .two { max-width: none; grid-template-columns: minmax(0, 1fr) 460px 460px; } .side { display: contents; } .side h2 { margin-top: 0; } }
  .lead { font-size: 13px; color: var(--dim); margin: 6px 4px 14px; }
  .next { width: 100%; border-radius: 16px; background: var(--bg); border: 1px solid var(--line); padding: 14px; display: flex; gap: 12px; align-items: center; text-align: left; margin-bottom: 10px; }
  .next img { flex: none; width: 64px; height: 80px; object-fit: cover; border-radius: 6px; }
  .next span { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
  .next small { font-size: 12px; color: var(--acc); font-weight: 600; }
  .next b { font-size: 16px; }
  i { font-style: normal; font-size: 12px; color: var(--dim); }
  .row { width: 100%; display: flex; gap: 12px; align-items: center; padding: 10px 0; border: 0; border-top: 1px solid var(--hair); background: none; text-align: left; }
  .row img { flex: none; width: 40px; height: 50px; object-fit: cover; border-radius: 4px; background: var(--raised); }
  .date { flex: none; width: 44px; text-align: center; display: flex; flex-direction: column; }
  .date small { font-size: 11px; color: var(--dim); line-height: 1.2; }
  .date b { font-size: 19px; line-height: 1.1; }
  .t { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
  .t b { font-size: 14px; font-weight: 500; }
  h2 { font-size: 13px; color: var(--dim); font-weight: 600; margin: 24px 4px 8px; }
  .none { color: var(--dim); font-size: 14px; padding: 20px 4px; }
</style>
