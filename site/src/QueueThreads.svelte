<script lang="ts">
  // The posts of Threads: what waits with the slot it takes, what is out with its link and numbers.
  import { MAX_TEXT, SLOTS, type ThreadPost, type ThreadState } from "../../src/site/threads";
  import { ask } from "./lib/api.svelte";
  import { dayName } from "./lib/posts.svelte";
  import Button from "./ui/Button.svelte";
  let posts = $state.raw<ThreadPost[] | null>(null), error = $state(""), open = $state<number | null>(null), busy = $state(false);
  async function call(method: string, path: string, body?: unknown) {
    busy = true;
    try {
      const r = await ask(path, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }), b = await r.json();
      if (!r.ok) throw new Error(b.error);
      posts = b.posts;
      error = "";
    } catch (e) {
      error = (e as Error).message;
    } finally { busy = false; }
  }
  void call("GET", "/api/threads");
  const OPEN = "https://helios-m42.x9b.dev";
  const src = (f: ThreadPost["photos"][number], z: "s" | "m") => `${OPEN}/${f.key.split("/")[0]}/${z}/${f.file}`;
  const page = (key: string) => { const [slug, photo] = key.split("/"); return `${OPEN}/${slug}?photo=${photo}`; };
  const order: Record<ThreadState, number> = { failed: 0, publishing: 1, approved: 2, draft: 3, published: 4 };
  const wait = $derived((posts ?? []).filter((p) => p.state !== "published").sort((a, b) => order[a.state] - order[b.state] || a.n - b.n));
  const out = $derived((posts ?? []).filter((p) => p.state === "published").sort((a, b) => b.slot!.localeCompare(a.slot!)));
  const drafts = $derived(wait.filter((p) => p.state === "draft")), ready = $derived(wait.filter((p) => p.state === "approved"));
  const when = (s: string) => `${dayName(s.slice(0, 10))}, ${s.slice(11)}`;
  const revs = (l: ThreadPost[]) => ({ posts: l.map((p) => ({ n: p.n, rev: p.rev })) });
  const bytes = (s: string) => new TextEncoder().encode(s).length;
</script>

{#snippet card(p: ThreadPost)}
  <article>
    <button class="head" aria-expanded={open === p.n} onclick={() => (open = open === p.n ? null : p.n)}>
      <span class="t"><small>{p.state === "publishing" ? "Going out now" : when(p.slot ?? p.plan ?? "")}</small><b>{p.name}</b><i>{p.photos.length} photos · {p.topic || "no topic"}</i></span>
      <span class={["st", p.state]}>{p.state}</span>
    </button>
    <div class="strip">{#each p.photos as f (f.key)}<a href={page(f.key)} target="_blank" rel="noreferrer" title={f.alt}><img src={src(f, "s")} alt={f.alt} loading="lazy" /></a>{/each}</div>
    {#if p.error}<p class="err">{p.error}</p>{/if}
    {#if open !== p.n}<p class="text">{p.text}</p>{/if}
    {#if p.state === "published"}
      <p class="nums">{#if p.stats}{p.stats.views} views · {p.stats.likes} likes · {p.stats.replies} replies · {p.stats.reposts + p.stats.quotes} reposts{:else}No numbers yet{/if}</p>
      {#if p.permalink}<a class="link" href={p.permalink} target="_blank" rel="noreferrer">Open on Threads</a>{/if}
    {/if}
    {#if open === p.n}
      <div class="edit">
        {#if p.state !== "published" && p.state !== "publishing"}
          <label>Text<textarea rows="4" value={p.text} onchange={(e) => call("PUT", `/api/threads/${p.n}`, { text: e.currentTarget.value })}></textarea><small>{bytes(p.text)} of {MAX_TEXT}</small></label>
          <label>Topic<input value={p.topic} maxlength="50" onchange={(e) => call("PUT", `/api/threads/${p.n}`, { topic: e.currentTarget.value })} /><small>One topic a post, it brings the people who follow it</small></label>
        {:else}<p class="text">{p.text}</p>{/if}
        <h3>Photos and their descriptions</h3>
        <ol>{#each p.photos as f (f.key)}<li><img src={src(f, "s")} alt="" loading="lazy" /><span>{f.alt || "No description"}</span>{#if p.state !== "published" && p.state !== "publishing" && p.photos.length > 2}<button class="drop" aria-label="Take the photo out" disabled={busy} onclick={() => call("PUT", `/api/threads/${p.n}`, { drop: f.key })}>×</button>{/if}</li>{/each}</ol>
      </div>
    {/if}
    {#if p.state === "draft" || p.state === "failed"}<Button small={false} disabled={busy} onclick={() => call("POST", "/api/threads/approve", revs([p]))}>{p.state === "failed" ? "Approve again" : "Approve"}</Button>
    {:else if p.state === "approved"}<Button kind="ghost" disabled={busy} onclick={() => call("POST", "/api/threads/unapprove", revs([p]))}>Take off</Button>{/if}
  </article>
{/snippet}

<main>
  <p class="lead">Every day at {SLOTS.join(" and ")}, Bangkok time. Approved posts take the next times in their order, drafts wait behind them.</p>
  {#if error}<p class="err">{error}</p>{/if}
  {#if drafts.length > 1}<div class="all"><Button kind="primary" disabled={busy} onclick={() => call("POST", "/api/threads/approve", revs(drafts))}>Approve all {drafts.length} drafts</Button><span>{ready.length} approved, {out.length} out</span></div>{/if}
  <div class="two">
    <section>{#each wait as p (p.n)}{@render card(p)}{:else}{#if posts}<p class="none">Nothing waits.</p>{/if}{/each}</section>
    {#if out.length}<section><h2>Published</h2>{#each out as p (p.n)}{@render card(p)}{/each}</section>{/if}
  </div>
</main>

<style>
  main { padding: 0 14px 24px; }
  @media (min-width: 900px) { main { padding: 0 24px 24px; } .two { max-width: 760px; } }
  @media (min-width: 1300px) { .two { max-width: 1500px; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 40px; align-items: start; } .two section:only-child { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 40px; align-items: start; } }
  .lead, .all span, .none { font-size: 13px; color: var(--dim); }
  .lead { margin: 6px 4px 14px; }
  .all { display: flex; align-items: center; gap: 14px; margin-bottom: 14px; }
  article { border-top: 1px solid var(--hair); padding: 12px 0 16px; }
  .head { width: 100%; min-height: 48px; padding: 0; border: 0; background: none; text-align: left; display: flex; gap: 12px; align-items: center; }
  .t { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .t small { font-size: 13px; color: var(--acc); font-weight: 600; }
  .t b { font-size: 16px; }
  i { font-style: normal; font-size: 13px; color: var(--dim); }
  .strip { display: flex; gap: 4px; overflow-x: auto; margin: 10px -14px; padding: 0 14px; scrollbar-width: none; }
  @media (min-width: 900px) { .strip { margin: 10px 0; padding: 0; } }
  .strip img { display: block; height: 150px; width: auto; background: var(--raised); }
  .text { white-space: pre-line; font-size: 15px; line-height: 1.45; margin: 0 0 12px; }
  .nums { font-size: 13px; color: var(--dim); margin: 0 0 4px; }
  .link { display: inline-flex; align-items: center; min-height: 48px; color: var(--acc); font-size: 15px; }
  .err { color: var(--rej); font-size: 14px; margin: 0 0 10px; }
  .st { flex: none; font-size: 12px; padding: 3px 8px; border-radius: 10px; background: #2a2a2a; }
  .approved { background: #2f4a36; color: #bfe6c8; } .publishing { background: var(--acc); color: var(--on-acc); } .published { background: #1e2a3a; color: #a8c7fa; } .failed { background: #4a2522; color: #f3b7b1; }
  .edit { display: flex; flex-direction: column; gap: 14px; margin-bottom: 14px; }
  label { display: flex; flex-direction: column; gap: 6px; font-size: 13px; color: var(--dim); }
  label small { font-size: 13px; }
  input, textarea { border-radius: 10px; border: 1px solid #333; background: #000; color: var(--fg); font: 400 16px/1.45 var(--font); padding: 10px 12px; width: 100%; color-scheme: dark; resize: vertical; }
  h2, h3 { font-size: 13px; color: var(--dim); font-weight: 600; margin: 8px 4px; }
  h3 { margin: 0; }
  ol { list-style: none; margin: 0; padding: 0; }
  li { display: flex; gap: 12px; align-items: center; padding: 6px 0; font-size: 14px; line-height: 1.4; }
  li img { flex: none; width: 48px; height: 60px; object-fit: cover; }
  li span { flex: 1; min-width: 0; }
  .drop { flex: none; width: 48px; height: 48px; border: 0; background: none; color: var(--dim); font-size: 22px; }
</style>
