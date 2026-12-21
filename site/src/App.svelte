<script lang="ts">
  // Routes: / the selections, /s/<slug> a selection, ?f=<id> a frame on top of it,
  // ?f=<id>&edit=1 the editor. History works with the phone's back gesture.
  import { onMount } from "svelte";
  import { net, selection, selections } from "./lib/api.svelte";
  import type { Frame, Summary } from "./lib/types";
  import Grid from "./Grid.svelte";
  import Viewer from "./Viewer.svelte";
  import Editor from "./Editor.svelte";

  let path = $state(location.pathname + location.search);
  let list = $state<Summary[] | null>(null);
  let sel = $state<{ summary: Summary; frames: Frame[] } | null>(null);
  let error = $state("");
  let filter = $state("all");

  const url = $derived(new URL(path, location.origin));
  const slug = $derived(url.pathname.match(/^\/s\/([a-z0-9-]+)/)?.[1] ?? null);
  const fid = $derived(Number(url.searchParams.get("f")) || null);
  const editing = $derived(url.searchParams.get("edit") === "1");

  export function go(to: string, replace = false) {
    if (replace) history.replaceState(null, "", to);
    else history.pushState(null, "", to);
    path = to;
  }

  async function load() {
    error = "";
    try {
      if (slug) {
        if (sel?.summary.slug !== slug) sel = await selection(slug);
      } else {
        sel = null;
        list = await selections();
      }
    } catch (e) {
      error = (e as Error).message;
    }
  }

  // reload when the route changes to another selection or back home
  $effect(() => {
    slug;
    load();
  });

  // the agent's render of an edit arrives later: look again while edits wait
  $effect(() => {
    if (!sel || !sel.frames.some((f) => f.edit_state === "pending")) return;
    const t = setInterval(async () => {
      if (!slug) return;
      const fresh = await selection(slug).catch(() => null);
      if (fresh && sel) for (const f of fresh.frames) {
        const old = sel.frames.find((x) => x.id === f.id);
        if (old && (old.rv !== f.rv || old.edit_state !== f.edit_state)) Object.assign(old, { rv: f.rv, edit_state: f.edit_state, edit: f.edit });
      }
    }, 15000);
    return () => clearInterval(t);
  });

  onMount(() => {
    const pop = () => (path = location.pathname + location.search);
    addEventListener("popstate", pop);
    return () => removeEventListener("popstate", pop);
  });

  const shown = $derived(
    sel
      ? sel.frames.filter((f) =>
          filter === "all" ? true : filter === "open" ? f.flag === 0 : filter === "pick" ? f.flag === 1 : filter === "rej" ? f.flag === -1 : filter === "stars" ? f.stars > 0 : f.edit !== null,
        )
      : [],
  );
  const current = $derived(sel && fid ? sel.frames.find((f) => f.id === fid) ?? null : null);
</script>

{#if error}
  <div class="empty">{error} <button onclick={load}>retry</button></div>
{:else if slug && sel}
  <Grid {sel} {shown} bind:filter open={(f) => go(`/s/${slug}?f=${f.id}`)} home={() => go("/")} />
  {#if current && !editing}
    <Viewer frame={current} list={shown} move={(f) => go(`/s/${slug}?f=${f.id}`, true)} close={() => go(`/s/${slug}`)} edit={() => go(`/s/${slug}?f=${current.id}&edit=1`)} />
  {/if}
  {#if current && editing}
    {#key current.id}
      <Editor frame={current} done={() => go(`/s/${slug}?f=${current.id}`, true)} />
    {/key}
  {/if}
{:else if !slug && list}
  <header>
    <h1>zerno</h1>
    <div class="note">Selections the agent made for you. Picks, stars and edits go to the agent.</div>
  </header>
  <main>
    {#if list.length}
      <div class="sels">
        {#each list as s (s.slug)}
          <a class="sel" href="/s/{s.slug}" onclick={(e) => (e.preventDefault(), go(`/s/${s.slug}`))}>
            <b>{s.title}</b>
            <div class="meta">{s.frames} frames · {s.picked} picked · {s.rejected} rejected{s.note ? ` · ${s.note}` : ""}</div>
          </a>
        {/each}
      </div>
    {:else}
      <div class="empty">Nothing here yet. Ask the agent for a selection.</div>
    {/if}
  </main>
{/if}

{#if net.waiting && net.offline}
  <div class="net">offline — {net.waiting} waiting, will send</div>
{:else if net.error}
  <button class="net err" onclick={() => (net.error = "")}>{net.error}</button>
{/if}

<style>
  header { padding: calc(env(safe-area-inset-top) + 12px) 14px 10px; border-bottom: 1px solid var(--line); }
  h1 { font-size: 17px; margin: 0; font-weight: 600; }
  .note { color: var(--dim); font-size: 13px; margin-top: 4px; }
  main { padding: 10px; }
  .sels { display: grid; gap: 10px; max-width: 720px; margin: 0 auto; }
  .sel { display: block; border: 1px solid var(--line); border-radius: 10px; padding: 12px 14px; }
  .sel b { font-weight: 600; }
  .meta { color: var(--dim); font-size: 13px; margin-top: 3px; }
  .empty { color: var(--dim); text-align: center; padding: 40px 0; }
  .net { position: fixed; left: 50%; bottom: calc(env(safe-area-inset-bottom) + 96px); transform: translateX(-50%); background: #333; padding: 6px 12px; border-radius: 14px; font-size: 13px; z-index: 50; border: 0; }
  .net.err { background: var(--rej); color: #000; }
</style>
