<script lang="ts">
  // grain's shell. Routes: / the library, /s/<slug> a selection, /albums, /albums/<series>[/<n>[/preview]],
  // /queue, /agent;
  // ?f=<id> a frame of a selection in the editor, the one screen a frame has. The phone has tabs at the
  // bottom, the desktop a sidebar; the frame and the editor open over both. History works
  // with the phone's back gesture.
  import { onMount, untrack } from "svelte";
  import { finish, get, net, selection, selections } from "./lib/api.svelte";
  import { byStage } from "./lib/stage";
  import Splash from "./lib/Splash.svelte";
  import type { AgentStatus, Frame, Summary } from "./lib/types";
  import Agent from "./Agent.svelte";
  import Editor from "./Editor.svelte";
  import Grid from "./Grid.svelte";
  import Login from "./Login.svelte";
  import { backButton } from "./lib/telegram";
  import { motion } from "./lib/motion";
  import { EASE } from "./lib/moves";
  import { loadSeries, pub } from "./lib/posts.svelte";
  import Albums from "./Albums.svelte";
  import Compose from "./Compose.svelte";
  import Preview from "./Preview.svelte";
  import Queue from "./Queue.svelte";
  import SeriesPage from "./SeriesPage.svelte";
  import Mark from "./ui/Mark.svelte";
  import SelectionCard from "./ui/SelectionCard.svelte";
  import Sidebar from "./ui/Sidebar.svelte";
  import TabBar from "./ui/TabBar.svelte";
  import TopBar from "./ui/TopBar.svelte";

  let path = $state(location.pathname + location.search);
  let list = $state<Summary[] | null>(null);
  let sel = $state<{ summary: Summary; frames: Frame[] } | null>(null);
  let status = $state<AgentStatus | null>(null);
  let error = $state("");
  let filter = $state("all");
  let wide = $state(innerWidth >= 900);
  let syncedAt = $state<Date | null>(null);
  let now = $state(Date.now());

  const url = $derived(new URL(path, location.origin));
  const slug = $derived(url.pathname.match(/^\/s\/([a-z0-9-]+)/)?.[1] ?? null);
  const screen = $derived(slug ? "selection" : url.pathname.startsWith("/albums") ? "albums" : url.pathname === "/queue" ? "queue" : url.pathname === "/agent" ? "agent" : "library");
  const album = $derived(url.pathname.match(/^\/albums\/([a-z0-9-]+)(?:\/(\d+)(\/preview)?)?$/));
  const series = $derived(album ? (pub.series?.find((s) => s.slug === album[1]) ?? null) : null);
  const post = $derived(series && album?.[2] ? (series.posts.find((p) => p.n === Number(album[2])) ?? null) : null);
  const fid = $derived(Number(url.searchParams.get("f")) || null);

  export function go(to: string, replace = false) {
    if (to === path) return;
    // a newer page waits on the site: the way to another screen is the moment to take it
    if (stale && !to.includes("?") && !net.waiting && !net.offline && !Object.keys(pub.dirty).length) return void location.assign(to);
    if (replace) history.replaceState(null, "", to);
    else history.pushState(null, "", to);
    path = to;
    if (!to.includes("?")) scrollTo(0, 0);
  }

  // an open tab learns that the site has a newer page: nothing is reloaded under the hand
  let stale = false;
  const mine = () => document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/"]')?.getAttribute("src");
  async function look() {
    if (stale || document.visibilityState !== "visible" || !mine()) return;
    const html = await fetch("/", { cache: "no-store" }).then((r) => (r.ok ? r.text() : "")).catch(() => "");
    stale = html.includes("/assets/") && !html.includes(mine()!);
  }
  async function loadList() {
    try {
      list = await selections();
      syncedAt = new Date();
      error = "";
    } catch (e) {
      if (!list) error = (e as Error).message;
    }
  }
  async function loadStatus() {
    status = await get<AgentStatus>("/api/agent-status").catch(() => status);
  }
  // Only the newest request may land: an older answer (another selection, or the same one
  // asked before) is dropped, so switching back and forth never shows a stale grid.
  let selReq = 0;
  async function loadSel(s: string) {
    const mine = ++selReq;
    if (sel?.summary.slug !== s) sel = null;
    try {
      const got = await selection(s);
      if (mine !== selReq) return;
      sel = got;
      syncedAt = new Date();
    } catch (e) {
      if (mine === selReq) error = (e as Error).message;
    }
  }

  async function setDone(done: boolean) {
    const got = sel && (await finish(sel.summary.slug, done));
    if (got && sel) (Object.assign(sel.summary, got), loadList());
  }

  // The loads read state they also write (sel, list, status): untracked, or every answer
  // would start the effect again and the page would ask the server in an endless loop.
  $effect(() => {
    const s = slug;
    if (s) untrack(() => loadSel(s));
  });
  $effect(() => {
    screen;
    untrack(() => {
      loadList();
      loadStatus();
    });
  });

  // Albums and the queue: once per visit of the screen; every write answers with the new state
  $effect(() => {
    if (screen === "albums" || screen === "queue") untrack(() => loadSeries());
  });

  // the agent's render of an edit arrives later: look again while edits wait
  $effect(() => {
    if (!sel || !sel.frames.some((f) => f.edit_state === "pending")) return;
    const s = sel.summary.slug;
    const t = setInterval(async () => {
      const fresh = await selection(s).catch(() => null);
      if (fresh && sel && sel.summary.slug === s)
        for (const f of fresh.frames) {
          const old = sel.frames.find((x) => x.id === f.id);
          if (old && (old.rv !== f.rv || old.edit_state !== f.edit_state)) Object.assign(old, { rv: f.rv, edit_state: f.edit_state, edit: f.edit });
        }
      loadStatus();
    }, 15000);
    return () => clearInterval(t);
  });

  onMount(() => {
    const pop = () => (path = location.pathname + location.search);
    const resize = () => (wide = innerWidth >= 900);
    const tick = setInterval(() => (now = Date.now()), 30000);
    const news = setInterval(look, 300000);
    document.addEventListener("visibilitychange", look);
    addEventListener("popstate", pop);
    addEventListener("resize", resize);
    return () => {
      removeEventListener("popstate", pop);
      removeEventListener("resize", resize);
      clearInterval(tick);
      clearInterval(news);
      document.removeEventListener("visibilitychange", look);
    };
  });

  const shown = $derived(
    sel
      ? sel.frames.filter((f) =>
          filter === "all" ? true : filter === "open" ? f.flag === 0 : filter === "pick" ? f.flag === 1 : filter === "rej" ? f.flag === -1 : filter === "stars" ? f.stars > 0 : f.edit !== null,
        )
      : [],
  );
  const current = $derived(sel && fid ? (sel.frames.find((f) => f.id === fid) ?? null) : null);
  // the frames one walks through: what the grid showed when the frame was opened, so a
  // reject under "Unmarked" does not pull the row from under the hand
  let walk = $state.raw<Frame[]>([]);
  const opened = $derived(current !== null);
  $effect(() => {
    const on = opened, s = sel;
    untrack(() => (walk = !on || !s ? [] : shown.includes(current!) ? shown : s.frames));
  });
  // from screen to screen: a step deeper comes from the right, a step back from the left, a tab
  // only fades. The new screen is there at once and answers while it settles.
  let content = $state<HTMLElement>();
  const place = $derived(url.pathname);
  let was = location.pathname;
  const depth = (p: string) => p.split("/").filter(Boolean).length;
  $effect(() => {
    const to = place;
    if (to === was || !content) return;
    const d = [was, to].some((p) => depth(p) > 1) ? Math.sign(depth(to) - depth(was)) : 0;
    was = to;
    content.animate([{ opacity: 0, transform: d && !wide ? `translate3d(${d * 28}px, 0, 0)` : "none" }, { opacity: 1, transform: "none" }], { duration: motion(180), easing: EASE });
  });
  $effect(() => backButton(path !== "/"));
  const waiting = $derived(status?.waiting.length ?? 0);
  const synced = $derived.by(() => {
    if (!syncedAt) return "not yet";
    const m = Math.floor((now - syncedAt.getTime()) / 60000);
    return m < 1 ? "just now" : `${m} min ago`;
  });
  const TABS = [
    { key: "library", label: "Library", icon: "library" },
    { key: "albums", label: "Albums", icon: "albums" },
    { key: "queue", label: "Queue", icon: "queue" },
    { key: "agent", label: "Agent", icon: "agent" },
  ] as const;
</script>

{#if net.out}<Login />{:else}
{#if !list && !error}<Splash note="Selections from the site" />{/if}

<div class={["shell", wide && "wide"]}>
  {#if wide}
    <Sidebar list={list ?? []} here={url.pathname} {waiting} {synced} offline={net.offline} {go} />
  {/if}
  <div class="content" bind:this={content}>
    {#if error && !list}
      <div class="fail">
        <Mark size={56} />
        <b>The site does not answer</b>
        <p>{error}. Is this device on the internet? What you changed is kept here and goes out later.</p>
        <button onclick={() => ((error = ""), loadList())}>Try again</button>
      </div>
    {:else if screen === "selection"}
      {#if sel}
        <Grid {sel} {shown} bind:filter open={(f) => go(`/s/${slug}?f=${f.id}`)} home={() => go("/")} finish={setDone} />
      {:else}
        <TopBar title="…" back={() => go("/")} />
        <div class="skeleton">{#each Array(18) as _}<div></div>{/each}</div>
      {/if}
    {:else if screen === "agent"}
      <TopBar title="Agent" sub="Edits carried into the RAF" large={!wide} />
      <Agent {status} {go} />
    {:else if series && post && album?.[3]}
      <Preview {series} {post} {go} />
    {:else if series && post}
      <Compose {series} {post} {go} />
    {:else if series}
      <SeriesPage {series} {go} />
    {:else if screen === "albums"}
      <TopBar title="Albums" large={!wide} />
      <Albums {go} />
    {:else if screen === "queue"}
      <TopBar title="Queue" large={!wide} />
      <Queue at={url.searchParams.get("at")} {go} />
    {:else if list}
      <TopBar title="Library" large={!wide}>
        {#snippet lead()}{#if !wide}<Mark size={28} />{/if}{/snippet}
      </TopBar>
      {#if !wide}
        <button class="strip" onclick={() => go("/agent")}>
          <span class="dot" style:background={net.offline ? "var(--rej)" : waiting ? "var(--acc)" : "var(--pick)"}></span>
          <span class="t">{net.offline ? `Offline — ${net.waiting} changes wait here` : waiting ? `${waiting} ${waiting === 1 ? "edit waits" : "edits wait"} for the agent` : "Nothing waits for the agent"}</span>
          <span class="muted">synced {synced}</span>
        </button>
      {/if}
      <main class="lib">
        {#if list.length}
          {#each byStage(list) as g (g.key)}
            <h2>{g.label} <span>{g.list.length}</span></h2>
            <div class="sels">
              {#each g.list as s (s.slug)}
                <SelectionCard {s} onclick={() => go(`/s/${s.slug}`)} />
              {/each}
            </div>
          {/each}
        {:else}
          <div class="fail">
            <div style="opacity: .45"><Mark size={72} /></div>
            <b>No selections yet</b>
            <p>Ask the agent in the terminal for a day, a trip or a theme — «отбери граффити за всё время» — and it appears here.</p>
          </div>
        {/if}
      </main>
    {/if}
  </div>
  {#if !wide && !current && !album}
    <TabBar tabs={[...TABS]} value={screen === "selection" ? "library" : screen} onpick={(k) => go(k === "library" ? "/" : `/${k}`)} badge={{ agent: waiting }} />
  {/if}
</div>

{#if current && walk.length}
  <Editor sel={slug!} original={sel!.summary.format === "original"} frame={current} list={walk} all={sel!.frames} move={(f) => go(`/s/${slug}?f=${f.id}`, true)} close={() => go(`/s/${slug}`)} />
{/if}

{#if net.offline && net.waiting && !wide}
  <div class="net">Offline — {net.waiting} {net.waiting === 1 ? "change waits" : "changes wait"}, sent when the site answers</div>
{:else if net.error}
  <button class="net err" onclick={() => (net.error = "")}>{net.error}</button>
{/if}

{/if}

<style>
  .shell { min-height: 100vh; min-height: 100dvh; display: flex; flex-direction: column; }
  .shell.wide { display: grid; grid-template-columns: 248px minmax(0, 1fr); height: 100vh; height: 100dvh; }
  .content { flex: 1; min-width: 0; }
  .wide .content { overflow: auto; }
  .lib { padding: 4px 12px 24px; }
  h2 { font-size: 15px; font-weight: 600; margin: 22px 2px 10px; } h2:first-child { margin-top: 4px; } h2 span { color: var(--dim); font-weight: 400; margin-left: 4px; }
  .sels { display: grid; gap: 12px; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); }
  @media (min-width: 900px) { .lib { padding: 16px 24px 24px; } .sels { grid-template-columns: repeat(auto-fill, minmax(clamp(280px, 18vw, 420px), 1fr)); gap: 16px; } }
  .strip { display: flex; align-items: center; gap: 10px; margin: 0 12px 12px; padding: 10px 12px; border-radius: 12px; background: var(--panel); border: 0; width: calc(100% - 24px); text-align: left; font-size: 13px; }
  .strip .t { flex: 1; }
  .strip .muted { font-size: 12px; }
  .dot { width: 8px; height: 8px; border-radius: 4px; flex: none; }
  .skeleton { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 4px; padding: 54px 10px; }
  .skeleton div { aspect-ratio: 4 / 5; border-radius: 4px; background: linear-gradient(90deg, #161616, #202020, #161616); background-size: 400px 100%; animation: sh 1.4s linear infinite; }
  @keyframes sh { from { background-position: -200px 0; } to { background-position: 200px 0; } }
  @media (prefers-reduced-motion: reduce) { .skeleton div { animation: none; } }
  .fail { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 14px; padding: 90px 36px; max-width: 460px; margin: 0 auto; }
  .fail b { font-size: 19px; font-weight: 600; }
  .fail p { font-size: 14px; color: var(--dim); line-height: 1.5; margin: 0; }
  .fail button { height: 44px; padding: 0 18px; border-radius: 10px; border: 0; background: var(--acc); color: var(--on-acc); font-weight: 600; }
  .net { position: fixed; left: 12px; right: 12px; bottom: calc(env(safe-area-inset-bottom) + 72px); background: var(--raised); padding: 10px 14px; border-radius: 12px; font-size: 13px; z-index: 50; border: 0; text-align: left; }
  .net.err { background: var(--rej); color: #000; }
</style>
