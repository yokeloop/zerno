<script lang="ts">
  // A series: its idea, its posts in order and where each stands. "Order" turns the cards
  // into movable ones; a queued or published post holds its place.
  import { nn } from "../../src/site/compose";
  import { act, pub, shown, srcOf, whenName, type Series } from "./lib/posts.svelte";
  import Button from "./ui/Button.svelte";
  import PostState from "./ui/PostState.svelte";
  import TopBar from "./ui/TopBar.svelte";
  let { series, go }: { series: Series; go: (to: string) => void } = $props();

  let ordering = $state(false);
  let busy = $state(false);
  const posts = $derived(series.posts.map((p) => shown(series.slug, p)));
  const free = (n: number) => ["draft", "approved"].includes(posts[n - 1]?.state ?? "");
  const next = $derived(posts.find((p) => p.state === "draft"));
  const states = $derived((["draft", "approved", "queued", "published"] as const).map((k) => [k, posts.filter((p) => p.state === k).length] as const).filter(([, n]) => n));
  async function move(from: number, to: number) {
    busy = true;
    await act(series.slug, "move", () => ({ from, to }));
    busy = false;
  }
</script>

<div class="page">
<TopBar title="Series" back={() => go("/albums")}>
  {#snippet actions()}<Button kind="ghost" small onclick={() => (ordering = !ordering)}>{ordering ? "Done" : "Order"}</Button>{/snippet}
</TopBar>

<main>
  <div class="k">Series · {posts.length} posts · {posts.reduce((k, p) => k + p.frames.length, 0)} frames</div>
  <h1>{series.title}</h1>
  <p class="idea">{series.idea}</p>
  <div class="chips">{#each states as [k, n] (k)}<span>{k} {n}</span>{/each}</div>
  {#if pub.error}<button class="err" onclick={() => (pub.error = "")}>{pub.error}</button>{/if}

  <div class="list">
    {#each posts as p (p.n)}
      <div class="card">
        <button class="open" onclick={() => go(`/albums/${series.slug}/${p.n}`)}>
          <img class="cover" src={srcOf(p.frames[0], "s")} alt="" />
          <span class="body">
            <span class="top"><span class="dim">{nn(p.n)} · {p.state === "draft" && !p.date ? `planned ${whenName(p)}` : whenName(p)}</span><PostState state={p.state} off={p.off} /></span>
            <b>{p.name || "Untitled"}</b>
            <span class="dim">{p.place}</span>
            <span class="rest">{#each p.frames.slice(1) as f (f.id)}<img src={srcOf(f, "s")} alt="" />{/each}</span>
          </span>
        </button>
        {#if ordering}
          <span class="mv">
            <button disabled={busy || !free(p.n) || !free(p.n - 1)} onclick={() => move(p.n, p.n - 1)} aria-label="Post {p.n} up">↑</button>
            <button disabled={busy || !free(p.n) || !free(p.n + 1)} onclick={() => move(p.n, p.n + 1)} aria-label="Post {p.n} down">↓</button>
          </span>
        {/if}
      </div>
    {/each}
  </div>
</main>

<footer>
  <Button onclick={() => go("/queue")}>Queue</Button>
  {#if next}<Button kind="primary" onclick={() => go(`/albums/${series.slug}/${next.n}`)}>Continue with {nn(next.n)}</Button>{/if}
</footer>
</div>

<style>
  .page { min-height: 100vh; min-height: 100dvh; display: flex; flex-direction: column; }
  main { width: 100%; flex: 1; padding: 10px 14px 20px; max-width: 760px; margin: 0 auto; }
  @media (min-width: 900px) {
    main { padding: 20px 24px; max-width: none; margin: 0; width: 100%; flex: 1; }
    .idea { max-width: 70ch; }
    .list { display: grid !important; grid-template-columns: repeat(auto-fill, minmax(clamp(400px, 26vw, 640px), 1fr)); gap: 14px !important; }
    .cover { width: 104px !important; height: 130px !important; }
    .rest img { width: 32px !important; height: 40px !important; }
    footer { padding-left: 24px !important; } footer :global(.b) { flex: none !important; }
  }
  .k { font-size: 12px; color: var(--acc); font-weight: 600; }
  h1 { margin: 4px 0 0; font-size: 28px; line-height: 1.1; letter-spacing: -.01em; }
  .idea { margin: 8px 0 0; font-size: 14px; line-height: 1.45; color: #cfcfcf; }
  .chips { display: flex; gap: 6px; flex-wrap: wrap; margin: 12px 0 14px; }
  .chips span { padding: 4px 10px; border-radius: 13px; border: 1px solid var(--line); color: var(--dim); font-size: 12px; text-transform: capitalize; }
  .list { display: flex; flex-direction: column; gap: 10px; }
  .card { display: flex; background: var(--panel); border-radius: var(--r14); overflow: hidden; }
  .open { flex: 1; min-width: 0; display: flex; gap: 12px; padding: 10px; border: 0; background: none; text-align: left; }
  .cover { flex: none; width: 72px; height: 90px; object-fit: cover; border-radius: 6px; }
  .body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
  .top { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  .dim { font-size: 12px; color: var(--dim); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  b { font-size: 15px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .rest { display: flex; gap: 2px; margin-top: auto; overflow: hidden; }
  .rest img { flex: none; width: 22px; height: 28px; object-fit: cover; border-radius: 2px; }
  .mv { display: flex; flex-direction: column; border-left: 1px solid var(--hair); }
  .mv button { flex: 1; width: 48px; border: 0; background: none; font-size: 18px; }
  .mv button:disabled { opacity: .25; }
  .err { display: block; width: 100%; border: 1px solid var(--rej); color: var(--rej); background: none; border-radius: 10px; padding: 10px 12px; text-align: left; font-size: 13px; margin-bottom: 12px; }
  footer { position: sticky; bottom: 0; display: flex; gap: 8px; padding: 12px 14px calc(env(safe-area-inset-bottom) + 12px); border-top: 1px solid var(--hair); background: var(--bg); }
  footer :global(.b) { flex: 1; }
  footer :global(.primary) { flex: 2; }
</style>
