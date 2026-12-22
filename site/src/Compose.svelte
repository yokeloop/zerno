<script lang="ts">
  // One post of a series: the order of its frames, its texts, its hashtags, its day and time and the
  // approval. A frame is held with a tap and put with a second one (or dragged on the
  // desktop); held over another post it trades places with a frame there. The approval on
  // this screen is the photographer's word before the queue: it names the day and the time it shows.
  import { cleanTag, countTags, firstLine, MAX_TAGS, nn, problems, type SeriesPost } from "../../src/site/compose";
  import { act, change, dayName, pub, shown, srcOf, tenMinutes, whenName, type Series } from "./lib/posts.svelte";
  import Button from "./ui/Button.svelte";
  import InstaPost from "./ui/InstaPost.svelte";
  import PostState from "./ui/PostState.svelte";
  import TopBar from "./ui/TopBar.svelte";
  let { series, post, go }: { series: Series; post: SeriesPost; go: (to: string, replace?: boolean) => void } = $props();

  const slug = $derived(series.slug);
  const p = $derived(shown(slug, post));
  const locked = $derived(p.state === "queued" || p.state === "published");
  const bad = $derived(problems(series.title, p));
  const used = $derived(countTags(`${p.caption} ${p.tags.join(" ")}`));
  const pool = $derived(series.pool.filter((t) => !p.tags.includes(t)));
  const unsaved = $derived(`${slug}/${p.n}` in pub.dirty);
  const held = $derived(pub.held?.slug === slug ? pub.held : null);
  const here = $derived(held?.n === p.n ? p.frames.findIndex((f) => f.id === held.id) : -1);
  let busy = $state(false);
  let own = $state("");

  const to = (n: number) => go(`/albums/${slug}/${n}`, true);

  function put(i: number) {
    if (locked || busy) return;
    const id = p.frames[i].id;
    if (!held) return void (pub.held = { slug, n: p.n, id });
    const from = held;
    pub.held = null;
    if (from.id === id) return;
    if (from.n === p.n) {
      const order = p.frames.map((f) => f.id);
      order.splice(i, 0, order.splice(order.indexOf(from.id), 1)[0]);
      change(slug, p.n, { frames: order });
    } else run("swap", () => ({ a: { n: from.n, id: from.id }, b: { n: p.n, id } }));
  }
  async function run(path: string, body?: (s: Series) => object) {
    busy = true;
    await act(slug, path, body);
    busy = false;
  }
  const approve = () => {
    // the day and the time on the button are the ones approved, whatever the plan becomes meanwhile
    const n = p.n, date = p.plan, time = p.time;
    run(`${n}/approve`, (s) => ({ rev: s.posts.find((x) => x.n === n)!.rev, date, time }));
  };
  function addOwn(e: SubmitEvent) {
    e.preventDefault();
    const t = cleanTag(own);
    if (t && !p.tags.includes(t) && used < MAX_TAGS) change(slug, p.n, { tags: [...p.tags, t] });
    own = "";
  }
  const text = (k: "name" | "caption" | "place") => (e: Event) => change(slug, p.n, { [k]: (e.currentTarget as HTMLInputElement).value }, 700);
</script>

<TopBar title="Post {nn(p.n)} · {p.name || 'Untitled'}" sub={`${series.title} · ${unsaved ? (pub.offline ? "not saved, the site does not answer" : "saving…") : p.state}`} back={() => go(`/albums/${slug}`)}>
  {#snippet actions()}<span class="pv"><Button small onclick={() => go(`/albums/${slug}/${p.n}/preview`)}>Preview</Button></span>{/snippet}
</TopBar>

<div class="cols">
  <aside class="posts">
    {#each series.posts.map((x) => shown(slug, x)) as x (x.n)}
      <button class={["pr", x.n === p.n && "on"]} onclick={() => to(x.n)} ondragover={(e) => held && e.preventDefault()} ondragenter={() => held && x.n !== p.n && to(x.n)}>
        <img src={srcOf(x.frames[0], "s")} alt="" />
        <span><small>{nn(x.n)} · {dayName(x.plan)}</small><b>{x.name || "Untitled"}</b><PostState state={x.state} off={x.off} /></span>
      </button>
    {/each}
  </aside>

  <main>
    {#if pub.error}<button class="err" onclick={() => (pub.error = "")}>{pub.error}</button>{/if}
    <nav class="nums" aria-label="Posts of the series">
      {#each series.posts as x (x.n)}<button class={[x.n === p.n && "on"]} onclick={() => to(x.n)}>{nn(x.n)}</button>{/each}
    </nav>

    <section>
      <div class="h"><b>Order</b><span>{locked ? "Off the queue first to change it" : !held ? "Tap a frame, then its new place" : here >= 0 ? `Frame ${here + 1}: tap its new place, or another post` : `Tap the frame that trades places with one from ${nn(held.n)}`}</span></div>
      <div class="frames">
        {#each p.frames as f, i (f.id)}
          <button class={["f", here === i && "held", held && here !== i && "wait"]} disabled={locked || busy} onclick={() => put(i)} aria-label="Frame {i + 1}"
            draggable={!locked} ondragstart={() => (pub.held = { slug, n: p.n, id: f.id })} ondragover={(e) => e.preventDefault()} ondrop={(e) => (e.preventDefault(), held && put(i))} ondragend={() => (pub.held = null)}>
            <img src={srcOf(f, "s")} alt="" draggable="false" />
            <span class="n">{i + 1}</span>
            {#if f.edit_state === "pending"}<span class="pend" title="An edit waits for the agent">edit</span>{/if}
            {#if i === 0}<span class="cv">Cover</span>{/if}
          </button>
        {/each}
      </div>
    </section>

    <section class="day">
      <label>Day<input type="date" value={p.plan} disabled={locked} onchange={(e) => e.currentTarget.value && change(slug, p.n, { date: e.currentTarget.value })} /></label>
      <label>Bangkok time<input type="time" step="600" value={p.time} disabled={locked} onchange={(e) => e.currentTarget.value && change(slug, p.n, { time: (e.currentTarget.value = tenMinutes(e.currentTarget.value)) })} /></label>
      {#if p.permalink}<a class="link" href={p.permalink} target="_blank" rel="noreferrer">Open on Instagram</a>{/if}
    </section>

    <section class="fields">
      <label>Title<input value={p.name} oninput={text("name")} disabled={locked} maxlength="120" /><small>First line: {firstLine(series.title, p.n, p.name)}</small></label>
      <label>Caption<textarea rows="3" value={p.caption} oninput={text("caption")} disabled={locked}></textarea></label>
      <label>Place<input value={p.place} oninput={text("place")} disabled={locked} maxlength="200" /></label>
    </section>

    <section>
      <div class="h"><b>Hashtags</b><span class={["cnt", used >= MAX_TAGS && "full"]}>{used} / {MAX_TAGS}</span></div>
      <div class="tags">
        {#each p.tags as t (t)}<button class="tag" disabled={locked} onclick={() => change(slug, p.n, { tags: p.tags.filter((x) => x !== t) })} aria-label="Remove {t}">{t}{#if !locked}<i>×</i>{/if}</button>{/each}
      </div>
      {#if !locked}
        <div class="small">From the series' pool · tap to add</div>
        <div class="tags">
          {#each pool as t (t)}<button class="tag add" disabled={used >= MAX_TAGS} onclick={() => change(slug, p.n, { tags: [...p.tags, t] })}>+ {t}</button>{/each}
          <form onsubmit={addOwn}><input class="own" bind:value={own} placeholder="+ your own" aria-label="Your own hashtag" disabled={used >= MAX_TAGS} enterkeyhint="done" autocapitalize="none" /></form>
        </div>
      {/if}
    </section>

    {#if p.state === "draft" && bad.length}<ul class="bad">{#each bad as b (b)}<li>{b}</li>{/each}</ul>{/if}
  </main>

  <aside class="ig"><div class="cap"><b>As on Instagram</b></div><div class="phone">{#key p.n}<InstaPost title={series.title} post={p} />{/key}</div></aside>
</div>

<footer>
  {#if p.state === "published"}
    <span class="note">Published {dayName(p.plan)}</span>
  {:else if p.state === "queued"}
    <span class="note">{p.off ? "The agent takes it off the queue on its next run" : `In the queue for ${whenName(p)}`}</span>
    <Button disabled={busy} onclick={() => run(`${p.n}/${p.off ? "on" : "off"}`)}>{p.off ? "Leave it in" : "Take off the queue"}</Button>
  {:else if p.state === "approved"}
    <span class="note">Approved for {whenName(p)} · tell the agent to queue it</span>
    <Button disabled={busy} onclick={() => run(`${p.n}/unapprove`)}>Undo</Button>
  {:else}
    <Button kind="primary" disabled={busy || bad.length > 0} onclick={approve}>Approve for {whenName(p)}</Button>
  {/if}
</footer>

<style>
  .cols { display: flex; align-items: flex-start; }
  main { flex: 1; min-width: 0; max-width: 808px; padding: 12px 14px 20px; display: flex; flex-direction: column; gap: 18px; }
  .posts, .ig { display: none; }
  .h { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; font-size: 13px; }
  .h b { font-weight: 600; }
  .h span { font-size: 12px; color: var(--dim); text-align: right; }
  .h .cnt.full { color: var(--acc); font-weight: 600; }
  .nums { display: flex; gap: 6px; }
  .nums button { flex: 1; height: 34px; border-radius: 8px; border: 1px solid var(--line); background: none; color: var(--dim); font-size: 13px; }
  .nums .on { background: var(--raised); color: var(--fg); border-color: transparent; }
  .frames { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 4px; margin-top: 8px; }
  .f { position: relative; padding: 0; border: 0; border-radius: 5px; background: var(--panel); aspect-ratio: 4 / 5; overflow: hidden; }
  .f img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .f.wait img { opacity: .72; }
  .f.held { outline: 3px solid var(--acc); outline-offset: -3px; }
  .f.held img { opacity: .9; transform: scale(.94); }
  .f:disabled { cursor: default; }
  .n { position: absolute; left: 3px; top: 3px; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 9px; background: rgba(0, 0, 0, .72); color: #fff; font-size: 11px; font-weight: 600; display: flex; align-items: center; justify-content: center; }
  .pend { position: absolute; right: 3px; top: 3px; font-size: 10px; padding: 2px 5px; border-radius: 8px; background: var(--acc); color: var(--on-acc); }
  .cv { position: absolute; inset: auto 0 0; background: var(--acc); color: var(--on-acc); font-size: 10px; font-weight: 600; line-height: 18px; }
  .fields { display: flex; flex-direction: column; gap: 14px; }
  label { display: flex; flex-direction: column; gap: 6px; font-size: 13px; font-weight: 600; }
  label small { font-weight: 400; font-size: 12px; color: var(--dim); }
  main input, textarea { border-radius: 10px; border: 1px solid #333; background: #161616; color: var(--fg); font: 400 16px/1.45 var(--font); padding: 10px 12px; width: 100%; color-scheme: dark; }
  textarea { resize: vertical; }
  main input:focus, textarea:focus { outline: 2px solid var(--acc); outline-offset: 0; }
  main input:disabled, textarea:disabled { opacity: .6; }
  .tags { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
  .tag { height: 34px; padding: 0 12px; border-radius: 17px; border: 0; background: #2a2a2a; font-size: 13px; font-weight: 500; }
  .tag i { font-style: normal; color: var(--dim); margin-left: 7px; }
  .tag.add { border: 1px dashed #444; background: none; color: #cfcfcf; }
  .tag.add:disabled { color: var(--faint); }
  main .own { height: 34px; width: 130px; border-radius: 17px; border-style: dashed; padding: 0 12px; font-size: 16px; background: none; }
  .small { font-size: 12px; color: var(--dim); margin-top: 12px; }
  .day { display: flex; align-items: flex-end; gap: 14px; }
  .day label { flex: 1; max-width: 200px; }
  .link { color: #a8c7fa; font-size: 14px; padding-bottom: 12px; }
  .bad { margin: 0; padding: 10px 12px 10px 28px; border-radius: 10px; background: #1a1712; color: var(--acc); font-size: 13px; }
  .err { border: 1px solid var(--rej); color: var(--rej); background: none; border-radius: 10px; padding: 10px 12px; text-align: left; font-size: 13px; }
  footer { position: sticky; bottom: 0; z-index: 4; display: flex; gap: 10px; align-items: center; padding: 12px 14px calc(env(safe-area-inset-bottom) + 12px); border-top: 1px solid var(--hair); background: var(--bg); }
  footer :global(.primary) { flex: 1; }
  .note { flex: 1; font-size: 13px; color: var(--dim); }
  @media (min-width: 900px) {
    main { padding: 20px 24px; }
    .frames { gap: 8px; }
    footer :global(.primary) { flex: none; min-width: 280px; margin-left: auto; }
  }
  @media (min-width: 1180px) {
    .nums { display: none; }
    .posts { display: flex; flex: 0 0 230px; flex-direction: column; gap: 4px; padding: 16px 10px; border-right: 1px solid var(--hair); align-self: stretch; }
    .pr { display: flex; gap: 10px; align-items: center; padding: 8px; border-radius: 10px; border: 0; background: none; text-align: left; }
    .pr.on { background: #1f1f1f; }
    .pr img { flex: none; width: 44px; height: 55px; object-fit: cover; border-radius: 4px; }
    .pr > span { min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 2px; }
    .pr small { font-size: 12px; color: var(--dim); }
    .pr b { font-size: 14px; font-weight: 600; max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  }
  @media (min-width: 1380px) {
    .pv { display: none; }
    .ig { display: flex; flex: 0 0 380px; flex-direction: column; gap: 10px; padding: 20px; margin-left: auto; border-left: 1px solid var(--hair); background: #0a0a0a; align-self: stretch; }
    .cap { font-size: 13px; }
    .phone { border-radius: 26px; border: 1px solid #2a2a2a; overflow: hidden; }
  }
</style>
