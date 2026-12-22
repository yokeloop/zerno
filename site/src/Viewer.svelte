<script lang="ts">
  import { onMount } from "svelte";
  import { cubicOut } from "svelte/easing";
  import { fade, scale } from "svelte/transition";
  import { motion } from "./lib/motion";
  import { decide } from "./lib/api.svelte";
  import { aspect } from "./lib/look";
  import Pic from "./lib/Pic.svelte";
  import Stage from "./lib/Stage.svelte";
  import Review from "./Review.svelte";
  import Compare from "./lib/Compare.svelte";
  import type { Frame } from "./lib/types";

  let { sel, frame, list, move, close, edit }: { sel: string; frame: Frame; list: Frame[]; move: (f: Frame) => void; close: () => void; edit: () => void } = $props();

  let stageW = $state(0);
  let stageH = $state(0);
  let toast = $state("");
  let holding = $state(false);
  let comparing = $state(false);
  let reviewing = $state(false);

  const k = $derived(list.indexOf(frame));
  const ratio = $derived(aspect(frame, frame.edit));
  const width = $derived(stageW && stageH ? Math.min(stageW, stageH * ratio) : 0);
  const rendered = $derived(frame.rv !== null && frame.edit_state === "applied");

  function say(t: string) {
    toast = t;
    setTimeout(() => (toast = ""), 1600);
  }
  $effect(() => {
    frame.id;
    comparing = false;
  });
  function step(d: number) {
    const g = list[k + d];
    if (g) move(g);
    else say(d > 0 ? "last frame" : "first frame");
  }
  function set(change: { flag?: -1 | 0 | 1; stars?: number }) {
    if (change.flag !== undefined) frame.flag = change.flag;
    if (change.stars !== undefined) frame.stars = change.stars;
    decide(sel, frame.id, change);
    // a pick or a reject moves on; stars keep the frame on screen
    if (change.flag) {
      const g = list[k + 1] ?? null;
      if (g && g !== frame) move(g);
    }
  }

  // neighbours load ahead
  $effect(() => {
    for (const d of [1, -1]) {
      const g = list[k + d];
      if (g) new Image().src = g.rv && g.edit_state === "applied" ? `/img/${g.id}-r.jpg?v=${g.rv}` : `/img/${g.id}-m.jpg?v=${g.v}`;
    }
  });

  onMount(() => {
    document.body.style.overflow = "hidden";
    const key = (e: KeyboardEvent) => {
      const c = e.key.toLowerCase();
      if (c === "arrowright" || c === " ") (e.preventDefault(), step(1));
      else if (c === "arrowleft") step(-1);
      else if (c === "escape") close();
      else if (c === "p") set({ flag: 1 });
      else if (c === "x") set({ flag: -1 });
      else if (c === "u") set({ flag: 0 });
      else if (c === "e") edit();
      else if (/^[0-5]$/.test(c)) set({ stars: Number(c) });
    };
    addEventListener("keydown", key);
    return () => {
      removeEventListener("keydown", key);
      document.body.style.overflow = "";
    };
  });

  let t0: { x: number; y: number; at: number } | null = null;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  function down(e: PointerEvent) {
    if (comparing) return;
    t0 = { x: e.clientX, y: e.clientY, at: Date.now() };
    if (rendered) holdTimer = setTimeout(() => (holding = true), 350);
  }
  function up(e: PointerEvent) {
    clearTimeout(holdTimer);
    if (comparing) return;
    if (holding) return void (holding = false);
    if (!t0) return;
    const dx = e.clientX - t0.x, dy = e.clientY - t0.y;
    t0 = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) step(dx < 0 ? 1 : -1);
    else if (dy > 90 && Math.abs(dy) > Math.abs(dx)) close();
  }
</script>

<div class="view" in:scale={{ start: 0.94, duration: motion(220), easing: cubicOut }} out:fade={{ duration: motion(160) }}>
  <div class="top">
    <span>{k + 1} / {list.length}</span>
    <span>{frame.captured.replace("T", " ").slice(0, 16)}{frame.place ? ` · ${frame.place}` : ""}</span>
    <button class="x" onclick={close} aria-label="close">×</button>
  </div>
  <div class="stage" bind:clientWidth={stageW} bind:clientHeight={stageH} onpointerdown={down} onpointerup={up} onpointercancel={() => (clearTimeout(holdTimer), (holding = false), (t0 = null))} role="presentation">
    {#if width}
      <div class="pic" style:width="{width}px">
        {#key frame.id}
          {#if comparing && rendered}
            <Compare {frame} />
          {:else if holding}
            <img class="cam" src="/img/{frame.id}-m.jpg?v={frame.v}" alt="" draggable="false" />
          {:else}
            {#if frame.edit && frame.edit_state === "pending"}
              <div class="glbox" style:aspect-ratio={ratio}><Stage {frame} edit={frame.edit} /></div>
            {:else}
              <Pic {frame} eager />
            {/if}
          {/if}
        {/key}
      </div>
    {/if}
    {#if frame.flag}<div class={["mark", (frame.flag === 1) && "pick", (frame.flag === -1) && "rej"]}>{frame.flag === 1 ? "picked" : "rejected"}</div>{/if}
    {#if holding}<div class="mark cmp">before the edit</div>{/if}
    {#if toast}<div class="toast">{toast}</div>{/if}
  </div>
  <div class="info">
    {#if frame.note}<span class="why">{frame.note}</span> · {/if}{frame.file} · #{frame.id}{frame.group !== null ? ` · near-duplicates ≈${frame.group}` : ""}
    {#if frame.edit_state === "pending"}<div class="wait">Edit sent: the agent renders it from the RAF. Until then you see the browser's preview of it.</div>{/if}
    {#if rendered}
      <div class="dim">Rendered from the RAF. <button class="link" onclick={() => (comparing = !comparing)}>{comparing ? "Close compare" : "Before and after ⇆"}</button> · <button class="link" onclick={() => (reviewing = true)}>Versions</button></div>
    {/if}
  </div>
  <div class="bar">
    <button class={["rej", (frame.flag === -1) && "on"]} onclick={() => set({ flag: frame.flag === -1 ? 0 : -1 })}>✕</button>
    <div class="stars">
      {#each [1, 2, 3, 4, 5] as n (n)}
        <button class={[n <= frame.stars && "on"]} onclick={() => set({ stars: frame.stars === n ? 0 : n })}>★</button>
      {/each}
    </div>
    <button class="edit" onclick={edit}>✎ Edit</button>
    <button class={["pick", (frame.flag === 1) && "on"]} onclick={() => set({ flag: frame.flag === 1 ? 0 : 1 })}>✓</button>
  </div>
</div>

{#if reviewing}<Review {frame} close={() => (reviewing = false)} />{/if}

<style>
  .view { position: fixed; inset: 0; background: #000; z-index: 20; display: flex; flex-direction: column; }
  .top { display: flex; justify-content: space-between; align-items: center; padding: calc(env(safe-area-inset-top) + 8px) 12px 6px; color: var(--dim); font-size: 13px; gap: 10px; }
  .x { background: none; border: 0; font-size: 22px; padding: 2px 8px; }
  .stage { flex: 1; position: relative; display: flex; align-items: center; justify-content: center; overflow: hidden; touch-action: none; user-select: none; }
  .pic { position: relative; }
  .cam { display: block; width: 100%; }
  .mark { position: absolute; top: 10px; left: 50%; transform: translateX(-50%); font-size: 13px; padding: 3px 10px; border-radius: 12px; color: #000; }
  .mark.pick { background: var(--pick); }
  .mark.rej { background: var(--rej); }
  .mark.cmp { background: var(--fg); top: auto; bottom: 10px; }
  .toast { position: absolute; bottom: 12px; left: 50%; transform: translateX(-50%); background: #333; padding: 5px 12px; border-radius: 14px; font-size: 13px; }
  .info { padding: 6px 14px 0; font-size: 13px; color: var(--dim); min-height: 22px; }
  .why { color: var(--fg); }
  .wait { color: var(--star); margin-top: 3px; }
  .dim { margin-top: 3px; }
  .glbox { position: relative; width: 100%; }
  .link { background: none; border: 0; color: var(--acc); padding: 0; font-size: 13px; }
  .bar { display: grid; grid-template-columns: 56px 1fr auto 56px; align-items: center; gap: 8px; padding: 10px 12px calc(env(safe-area-inset-bottom) + 12px); }
  .bar > button { border-radius: 10px; border: 1px solid var(--line); background: var(--panel); padding: 12px 0; font-size: 18px; }
  .bar .edit { font-size: 14px; padding: 12px 12px; }
  .rej.on { background: var(--rej); color: #000; border-color: var(--rej); }
  .pick.on { background: var(--pick); color: #000; border-color: var(--pick); }
  .stars { display: flex; justify-content: center; }
  .stars button { border: 0; background: none; color: #555; font-size: 24px; padding: 4px 2px; }
  .stars button.on { color: var(--star); }
</style>
