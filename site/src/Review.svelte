<script lang="ts">
  // The versions of a frame under a shutter. Every render the agent made from the RAF is a
  // version; the start (before any edit) is the first. A and B choose the two sides, drag
  // the shutter to compare; "Use B" makes B the frame's edit again (no new render needed).
  // "All steps" lists every step of the history between them.
  import { onMount } from "svelte";
  import { describe, geometryOf, NO_EDIT, type Edit } from "../../src/site/edit";
  import { history, saveEdit } from "./lib/api.svelte";
  import Pic from "./lib/Pic.svelte";
  import type { Frame, Step, Version } from "./lib/types";
  import Button from "./ui/Button.svelte";
  import HistoryStep from "./ui/HistoryStep.svelte";
  import Segmented from "./ui/Segmented.svelte";
  import TopBar from "./ui/TopBar.svelte";
  import VersionRow from "./ui/VersionRow.svelte";

  let { frame, close }: { frame: Frame; close: () => void } = $props();

  let versions = $state<Version[]>([]);
  let steps = $state<Step[]>([]);
  let a = $state("start");
  let b = $state("");
  let view = $state<"versions" | "steps">("versions");
  let x = $state(0.5);
  let box: HTMLDivElement | undefined = $state();

  onMount(async () => {
    const h = await history(frame.id).catch(() => ({ steps: [], versions: [] }));
    versions = h.versions;
    steps = h.steps;
    b = versions[0]?.rv ?? "start";
    a = versions[1]?.rv ?? "start";
  });

  const nameOf = (rv: string) => (rv === "start" ? "Start" : `v${versions.length - versions.findIndex((v) => v.rv === rv)}`);
  const editOf = (rv: string): Edit => versions.find((v) => v.rv === rv)?.edit ?? NO_EDIT;
  const time = (iso: string) => new Date(iso).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  // the start is drawn with B's geometry so the two sides line up
  const geometry = $derived(geometryOf(editOf(b === "start" ? a : b)));
  const ratio = $derived.by(() => {
    const e = b === "start" ? editOf(a) : editOf(b);
    const [W, H] = e.turn % 2 ? [frame.h, frame.w] : [frame.w, frame.h];
    const c = e.crop ?? { l: 0, t: 0, r: 1, b: 1 };
    return (W * (c.r - c.l)) / (H * (c.b - c.t));
  });
  const chips = (e: Edit) => describe(NO_EDIT, e).split(", ").filter((s) => s !== "No change");

  function move(e: PointerEvent) {
    if (!box || (e.type === "pointermove" && e.buttons === 0 && e.pointerType === "mouse")) return;
    const r = box.getBoundingClientRect();
    x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
  }
  function useB() {
    const e = b === "start" ? { ...NO_EDIT } : structuredClone($state.snapshot(editOf(b)) as Edit);
    frame.edit = b === "start" ? null : e;
    if (b !== "start") {
      frame.rv = b;
      frame.edit_state = "applied";
    }
    saveEdit(frame.id, e, `Back to ${nameOf(b)}`);
    close();
  }
</script>

{#snippet side(rv: string)}
  {#if rv === "start"}
    <Pic {frame} edit={geometry} eager />
  {:else}
    <img src="/img/{frame.id}-r-{rv}.jpg" alt="" draggable="false" />
  {/if}
{/snippet}

<div class="rv">
  <TopBar title="Versions" sub={`${frame.file} · #${frame.id}`} back={close}>
    {#snippet actions()}<Button kind="primary" small disabled={!b || (b !== "start" && frame.rv === b && frame.edit_state === "applied")} onclick={useB}>Use {nameOf(b)}</Button>{/snippet}
  </TopBar>
  <div class="body">
    <div class="stage">
      {#if b}
        <div class="cmp" bind:this={box} style:aspect-ratio={ratio} onpointerdown={(e) => ((e.currentTarget as Element).setPointerCapture(e.pointerId), move(e))} onpointermove={move} role="presentation">
          <div class="layer">{@render side(b)}</div>
          <div class="layer" style:clip-path="inset(0 {(1 - x) * 100}% 0 0)">{@render side(a)}</div>
          <div class="bar" style:left="{x * 100}%"><span>‹ ›</span></div>
          <div class="lab l">A · {nameOf(a)}</div>
          <div class="lab r">B · {nameOf(b)}</div>
        </div>
      {/if}
    </div>
    <div class="list">
      <Segmented options={[{ key: "versions", label: "Versions" }, { key: "steps", label: "All steps" }]} bind:value={view} />
      {#if view === "versions"}
        {#each versions as v (v.rv)}
          <VersionRow name={nameOf(v.rv)} at={time(v.at)} steps={chips(v.edit)} src="/img/{frame.id}-rs-{v.rv}.jpg" a={a === v.rv} b={b === v.rv} onA={() => (a = v.rv)} onB={() => (b = v.rv)} />
        {/each}
        <VersionRow name="Start" at="before the site" steps={["as the frame came"]} src="/img/{frame.id}-s.jpg?v={frame.v}" a={a === "start"} b={b === "start"} onA={() => (a = "start")} onB={() => (b = "start")} />
        {#if !versions.length}<div class="muted small">No version yet: the agent renders one when it carries an edit into the RAF.</div>{/if}
      {:else}
        {#each steps as s, i (s.n)}
          <HistoryStep label={s.label} at={time(s.at)} current={i === 0} mark={versions.some((v) => JSON.stringify(v.edit) === JSON.stringify(s.edit)) ? "rendered" : ""} />
        {/each}
        {#if !steps.length}<div class="muted small">No steps yet.</div>{/if}
      {/if}
    </div>
  </div>
</div>

<style>
  .rv { position: fixed; inset: 0; z-index: 35; background: var(--bg); display: flex; flex-direction: column; }
  .body { flex: 1; min-height: 0; display: grid; grid-template-rows: minmax(0, 1fr) auto; }
  @media (min-width: 900px) { .body { grid-template-rows: none; grid-template-columns: 1fr 360px; } }
  .stage { display: flex; align-items: center; justify-content: center; padding: 10px; min-height: 0; }
  .cmp { position: relative; max-width: 100%; max-height: 100%; height: 100%; touch-action: none; user-select: none; overflow: hidden; }
  .layer { position: absolute; inset: 0; }
  .layer img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .bar { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: #fff; box-shadow: 0 0 4px #000; pointer-events: none; }
  .bar span { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); background: #fff; color: #000; border-radius: 14px; padding: 3px 8px; font-size: 13px; }
  .lab { position: absolute; top: 8px; font-size: 12px; background: rgba(0, 0, 0, .6); padding: 2px 8px; border-radius: 10px; pointer-events: none; }
  .lab.l { left: 8px; }
  .lab.r { right: 8px; }
  .list { overflow: auto; padding: 10px 12px calc(env(safe-area-inset-bottom) + 12px); border-top: 1px solid var(--hair); max-height: 42vh; display: flex; flex-direction: column; gap: 4px; }
  @media (min-width: 900px) { .list { max-height: none; border-top: 0; border-left: 1px solid var(--hair); } }
  .small { font-size: 12px; padding: 8px; }
</style>
