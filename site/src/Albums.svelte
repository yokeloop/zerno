<script lang="ts">
  // Albums: the series the agent drafted, each with its posts' covers and where they stand, and
  // the selections that are out as pages of their own; a click opens the page itself.
  import Mark from "./ui/Mark.svelte";
  import { dayName, pub, srcOf } from "./lib/posts.svelte";
  let { go }: { go: (to: string) => void } = $props();
  // always five covers, so every card has one height: the first frame of each post, then the next ones
  const covers = (s: { posts: { frames: any[] }[] }) => {
    const out: any[] = [];
    for (let i = 0; out.length < 5 && i < 10; i++) for (const p of s.posts) if (p.frames[i] && out.length < 5) out.push(p.frames[i]);
    return out;
  };
  const count = (s: { posts: { state: string }[] }, k: string) => s.posts.filter((p) => p.state === k).length;
</script>

{#if pub.series?.length || pub.pages.length}
  <main>
    {#each pub.series ?? [] as s (s.slug)}
      <button class="card" onclick={() => go(`/albums/${s.slug}`)}>
        <span class="covers">{#each covers(s) as f (f.id)}<img src={srcOf(f, "s")} alt="" />{/each}</span>
        <b>{s.title}</b>
        <span class="meta">{s.posts.length} {s.posts.length === 1 ? "post" : "posts"} · {["draft", "approved", "queued", "published"].filter((k) => count(s, k)).map((k) => `${count(s, k)} ${k}`).join(" · ")}</span>
      </button>
    {/each}
    {#each pub.pages as g (g.slug)}
      <a class="card" href={g.url} target="_blank" rel="noreferrer">
        <span class="covers">{#each g.covers as f (f.id)}<img src={srcOf(f, "s")} alt="" />{/each}</span>
        <b>{g.title}</b>
        <span class="meta">{g.photos} photos · published {dayName(g.date)} · {g.locked ? "page with a password" : "open page"}</span>
      </a>
    {/each}
  </main>
{:else if pub.series}
  <main class="empty">
    <div style="opacity: .45"><Mark size={64} /></div>
    <b>No series yet</b>
    <p>Ask the agent for posts from your picks («собери посты») and the series appears here to compose.</p>
  </main>
{:else}
  <main class="empty"><p>{pub.offline ? "The site does not answer." : "Loading…"}</p></main>
{/if}

<style>
  main { padding: 4px 14px 24px; display: grid; gap: 12px; max-width: 760px; margin: 0 auto; }
  @media (min-width: 900px) { main:not(.empty) { padding: 16px 24px 24px; max-width: none; margin: 0; grid-template-columns: repeat(auto-fill, minmax(clamp(380px, 26vw, 620px), 1fr)); gap: 16px; align-items: start; } }
  a.card { color: inherit; text-decoration: none; }
  .card { background: var(--panel); border: 0; border-radius: var(--r14); overflow: hidden; padding: 0 0 12px; text-align: left; display: flex; flex-direction: column; gap: 3px; }
  .card b { font-size: 17px; font-weight: 600; padding: 9px 12px 0; }
  .covers { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 2px; }
  .covers img { width: 100%; aspect-ratio: 4 / 5; object-fit: cover; display: block; }
  .meta { font-size: 12px; color: var(--dim); padding: 0 12px; }
  .empty { justify-items: center; text-align: center; padding: 80px 36px; gap: 14px; max-width: 460px; }
  .empty b { font-size: 19px; }
  .empty p { font-size: 14px; color: var(--dim); line-height: 1.5; margin: 0; }
</style>
