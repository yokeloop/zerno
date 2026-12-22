<script lang="ts">
  // The queue: the next post large, every planned day below it, then what is out already.
  import { nn } from "../../src/site/compose";
  import { dayName, pub, shown, srcOf, whenName } from "./lib/posts.svelte";
  import PostState from "./ui/PostState.svelte";
  let { go }: { go: (to: string) => void } = $props();
  const plan = $derived(
    (pub.series ?? []).flatMap((s) => s.posts.filter((p) => p.state !== "published").map((p) => ({ s, p: shown(s.slug, p) }))).sort((a, b) => (a.p.plan < b.p.plan ? -1 : 1)),
  );
  const next = $derived(plan.find((x) => x.p.state === "queued"));
  const note = (p: (typeof plan)[number]["p"]) =>
    p.off ? "The agent takes it off on its next run" : p.state === "queued" ? "In the bucket, the timer publishes it" : p.state === "approved" ? "Approved, tell the agent to queue it" : "Draft, only planned";
  const parts = (d: string) => dayName(d).split(/[ ,]+/);
</script>

<main>
  <p class="lead">One post a day, Bangkok time</p>
  {#if next}
    <button class="next" onclick={() => go(`/albums/${next.s.slug}/${next.p.n}`)}>
      <img src={srcOf(next.p.frames[0], "s")} alt="" />
      <span><small>Next · {whenName(next.p)}</small><b>{next.s.title} · {nn(next.p.n)}</b><i>{next.p.name} · {next.p.frames.length} frames · {next.p.tags.length} tags</i></span>
    </button>
  {/if}
  {#each plan as { s, p } (`${s.slug}/${p.n}`)}
    {@const [wd, d, m] = parts(p.plan)}
    <button class="row" onclick={() => go(`/albums/${s.slug}/${p.n}`)}>
      <span class="date"><small>{wd}</small><b>{d}</b><small>{m}</small></span>
      <img src={srcOf(p.frames[0], "s")} alt="" />
      <span class="t"><b>{s.title} · {nn(p.n)}</b><i>{p.name}</i><i>{p.time} · {note(p)}</i></span>
      <PostState state={p.state} off={p.off} />
    </button>
  {:else}
    {#if pub.series}<p class="none">Nothing planned. Posts you approve in Albums come here with their day.</p>{/if}
  {/each}
  {#if pub.published.length}
    <h2>Published</h2>
    {#each pub.published as x (x.number)}
      {@const [wd, d, m] = parts(x.date)}
      <a class="row" href={x.permalink} target="_blank" rel="noreferrer">
        <span class="date"><small>{wd}</small><b>{d}</b><small>{m}</small></span>
        <img src="/img/p{x.number}-s.jpg" alt="" loading="lazy" />
        <span class="t"><b>{x.title}</b><i>{x.permalink ? "Open on Instagram" : ""}</i></span>
        <PostState state="published" />
      </a>
    {/each}
  {/if}
</main>

<style>
  main { padding: 0 14px 24px; max-width: 760px; margin: 0 auto; }
  .lead { font-size: 13px; color: var(--dim); margin: 6px 4px 14px; }
  .next { width: 100%; border-radius: 16px; background: #1a1712; border: 1px solid #3a2f1a; padding: 14px; display: flex; gap: 12px; align-items: center; text-align: left; margin-bottom: 10px; }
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
