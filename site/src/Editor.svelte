<script lang="ts">
  // The photographer's edit of one frame: quarter turns, the horizon, the crop,
  // exposure, contrast and saturation. Drawn over the camera copy here; the agent
  // carries it into the RAF and the render replaces the drawing.
  import { onMount, untrack } from "svelte";
  import { saveEdit } from "./lib/api.svelte";
  import Pic from "./lib/Pic.svelte";
  import { turned } from "./lib/look";
  import { NO_EDIT, type Edit, type Frame } from "./lib/types";

  let { frame, done }: { frame: Frame; done: () => void } = $props();

  type Rect = { l: number; t: number; r: number; b: number };
  const FULL: Rect = { l: 0, t: 0, r: 1, b: 1 };

  // the editor opens on one frame (App keys it by id): the draft starts from its edit then
  let draft = $state<Edit>(untrack(() => structuredClone($state.snapshot(frame.edit) ?? NO_EDIT)));
  let tab = $state<"crop" | "light">("crop");
  let ratio = $state<number | null>(null); // width / height in pixels, null is free
  let before = $state(false);
  let levelling = $state(false);
  let stageW = $state(0);
  let stageH = $state(0);

  const dims = $derived(turned(frame.w, frame.h, draft.turn));
  const k = $derived(stageW && stageH ? Math.min((stageW - 24) / dims[0], (stageH - 24) / dims[1]) : 0);
  const cw = $derived(dims[0] * k);
  const ch = $derived(dims[1] * k);
  const rect = $derived<Rect>(draft.crop ?? FULL);
  const changed = $derived(JSON.stringify(draft) !== JSON.stringify(frame.edit ?? NO_EDIT));

  const RATIOS: [string, number | null][] = [["Free", null], ["4:5", 4 / 5], ["1:1", 1], ["5:4", 5 / 4], ["3:2", 3 / 2], ["2:3", 2 / 3]];

  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
  const setCrop = (r: Rect) => {
    const full = r.l <= 0.0005 && r.t <= 0.0005 && r.r >= 0.9995 && r.b >= 0.9995;
    draft.crop = full ? null : { l: +r.l.toFixed(4), t: +r.t.toFixed(4), r: +r.r.toFixed(4), b: +r.b.toFixed(4) };
  };

  /** The largest rectangle of the ratio around the centre of the current one. */
  function pickRatio(q: number | null) {
    ratio = q;
    if (q === null) return;
    const fq = q * (dims[1] / dims[0]); // the ratio in fractions
    const cx = (rect.l + rect.r) / 2, cy = (rect.t + rect.b) / 2;
    let w = 1, h = w / fq;
    if (h > 1) (h = 1), (w = fq);
    const l = clamp(cx - w / 2, 0, 1 - w), t = clamp(cy - h / 2, 0, 1 - h);
    setCrop({ l, t, r: l + w, b: t + h });
  }

  function turn(d: 1 | -1) {
    const c = rect;
    // the crop turns with the picture
    const n: Rect = d === 1 ? { l: 1 - c.b, t: c.l, r: 1 - c.t, b: c.r } : { l: c.t, t: 1 - c.r, r: c.b, b: 1 - c.l };
    draft.turn = (draft.turn + (d === 1 ? 1 : 3)) % 4;
    setCrop(n);
    if (ratio) ratio = 1 / ratio;
  }

  // dragging the crop: a handle, its start and the rectangle then
  let drag: { h: string; x: number; y: number; r: Rect } | null = null;
  function grab(h: string, e: PointerEvent) {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag = { h, x: e.clientX, y: e.clientY, r: { ...rect } };
  }
  function pull(e: PointerEvent) {
    if (!drag || !cw) return;
    const dx = (e.clientX - drag.x) / cw, dy = (e.clientY - drag.y) / ch;
    const s = drag.r, MIN = 0.06;
    let { l, t, r, b } = s;
    if (drag.h === "move") {
      const w = s.r - s.l, h = s.b - s.t;
      l = clamp(s.l + dx, 0, 1 - w);
      t = clamp(s.t + dy, 0, 1 - h);
      return setCrop({ l, t, r: l + w, b: t + h });
    }
    if (drag.h.includes("w")) l = clamp(s.l + dx, 0, s.r - MIN);
    if (drag.h.includes("e")) r = clamp(s.r + dx, s.l + MIN, 1);
    if (drag.h.includes("n")) t = clamp(s.t + dy, 0, s.b - MIN);
    if (drag.h.includes("s")) b = clamp(s.b + dy, s.t + MIN, 1);
    if (ratio) {
      const fq = ratio * (dims[1] / dims[0]);
      // width leads on corners and side handles, height on top and bottom
      if (drag.h === "n" || drag.h === "s") {
        const w = (b - t) * fq, cx = (s.l + s.r) / 2;
        l = cx - w / 2;
        r = cx + w / 2;
      } else {
        const h = (r - l) / fq;
        if (drag.h.includes("n")) t = b - h;
        else if (drag.h.includes("s") || drag.h === "e" || drag.h === "w") {
          if (drag.h === "e" || drag.h === "w") {
            const cy = (s.t + s.b) / 2;
            t = cy - h / 2;
            b = cy + h / 2;
          } else b = t + h;
        }
      }
      if (l < 0 || r > 1 || t < 0 || b > 1) return; // the ratio would leave the frame: stop at the edge
    }
    setCrop({ l, t, r, b });
  }
  function drop() {
    drag = null;
  }

  function save() {
    const e = $state.snapshot(draft) as Edit;
    frame.edit = e;
    frame.edit_state = "pending";
    saveEdit(frame.id, e);
    done();
  }
  function reset() {
    draft = structuredClone(NO_EDIT);
    ratio = null;
  }

  onMount(() => {
    document.body.style.overflow = "hidden";
    const key = (e: KeyboardEvent) => {
      if ((e.target as Element)?.tagName === "INPUT") return;
      if (e.key === "Escape") done();
      else if (e.key === "Enter") save();
      else if (e.key === "\\") before = true;
    };
    const keyup = (e: KeyboardEvent) => e.key === "\\" && (before = false);
    addEventListener("keydown", key);
    addEventListener("keyup", keyup);
    return () => {
      removeEventListener("keydown", key);
      removeEventListener("keyup", keyup);
      document.body.style.overflow = "";
    };
  });

  // the result view: the whole edit, or the frame before it while "Before" is held
  const result = $derived<Edit>(before ? NO_EDIT : draft);
  const resultW = $derived.by(() => {
    const [W, H] = turned(frame.w, frame.h, result.turn);
    const c = result.crop ?? FULL;
    return Math.min(stageW - 24, (stageH - 24) * ((W * (c.r - c.l)) / (H * (c.b - c.t))));
  });

  const pct = (v: number) => `${(v * 100).toFixed(3)}%`;
  const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
</script>

<div class="ed">
  <div class="top">
    <button onclick={done}>Cancel</button>
    <button class="hold" onpointerdown={() => (before = true)} onpointerup={() => (before = false)} onpointerleave={() => (before = false)}>Before</button>
    <button class="save" disabled={!changed} onclick={save}>Save</button>
  </div>

  <div class="stage" bind:clientWidth={stageW} bind:clientHeight={stageH}>
    {#if k}
      {#if tab === "crop" && !before}
        <div class="canvas" style:width="{cw}px" style:height="{ch}px" onpointermove={pull} onpointerup={drop} role="presentation">
          <Pic {frame} edit={{ ...draft, crop: null }} eager />
          <div class="shade" style:clip-path="polygon(0 0, 100% 0, 100% 100%, 0 100%, 0 0, {pct(rect.l)} {pct(rect.t)}, {pct(rect.l)} {pct(rect.b)}, {pct(rect.r)} {pct(rect.b)}, {pct(rect.r)} {pct(rect.t)}, {pct(rect.l)} {pct(rect.t)})"></div>
          <div class="crop" style:left={pct(rect.l)} style:top={pct(rect.t)} style:width={pct(rect.r - rect.l)} style:height={pct(rect.b - rect.t)}
            onpointerdown={(e) => grab("move", e)} role="presentation">
            <div class={["thirds", (levelling) && "fine"]}></div>
            {#each HANDLES as h (h)}
              <div class="hd {h}" onpointerdown={(e) => grab(h, e)} role="presentation"></div>
            {/each}
          </div>
        </div>
      {:else}
        <div style:width="{resultW}px">
          <Pic {frame} edit={result} eager />
        </div>
      {/if}
    {/if}
  </div>

  <div class="tabs">
    <button class={[(tab === "crop") && "on"]} onclick={() => (tab = "crop")}>Crop</button>
    <button class={[(tab === "light") && "on"]} onclick={() => (tab = "light")}>Light</button>
    <button class="reset" onclick={reset}>Reset</button>
  </div>

  <div class="panel">
    {#if tab === "crop"}
      <div class="row ratios">
        {#each RATIOS as [name, q] (name)}
          <button class={[(ratio === q) && "on"]} onclick={() => pickRatio(q)}>{name}</button>
        {/each}
      </div>
      <div class="row">
        <button class="turn" onclick={() => turn(-1)} aria-label="turn left">↺</button>
        <label class="slider">
          <span ondblclick={() => (draft.angle = 0)} role="presentation">Horizon {draft.angle > 0 ? "+" : ""}{draft.angle.toFixed(1)}°</span>
          <input type="range" min="-15" max="15" step="0.1" bind:value={draft.angle}
            onpointerdown={() => (levelling = true)} onpointerup={() => (levelling = false)} />
        </label>
        <button class="turn" onclick={() => turn(1)} aria-label="turn right">↻</button>
      </div>
      <div class="row fine">
        <button onclick={() => (draft.angle = +clamp(draft.angle - 0.1, -15, 15).toFixed(1))}>−0.1°</button>
        <button onclick={() => (draft.angle = 0)}>level 0</button>
        <button onclick={() => (draft.angle = +clamp(draft.angle + 0.1, -15, 15).toFixed(1))}>+0.1°</button>
      </div>
    {:else}
      <label class="slider">
        <span ondblclick={() => (draft.exposure = 0)} role="presentation">Exposure {draft.exposure > 0 ? "+" : ""}{draft.exposure.toFixed(2)} EV</span>
        <input type="range" min="-2" max="2" step="0.05" bind:value={draft.exposure} />
      </label>
      <label class="slider">
        <span ondblclick={() => (draft.contrast = 0)} role="presentation">Contrast {draft.contrast > 0 ? "+" : ""}{draft.contrast}</span>
        <input type="range" min="-100" max="100" step="1" bind:value={draft.contrast} />
      </label>
      <label class="slider">
        <span ondblclick={() => (draft.saturation = 0)} role="presentation">Saturation {draft.saturation > 0 ? "+" : ""}{draft.saturation}</span>
        <input type="range" min="-100" max="100" step="1" bind:value={draft.saturation} />
      </label>
      <div class="hint">The picture here is an approximation; the agent renders the real one from the RAF. Double-tap a name to reset it.</div>
    {/if}
  </div>
</div>

<style>
  .ed { position: fixed; inset: 0; background: #0b0b0b; z-index: 30; display: flex; flex-direction: column; }
  .top { display: flex; justify-content: space-between; align-items: center; padding: calc(env(safe-area-inset-top) + 8px) 10px 6px; }
  .top button { background: none; border: 0; padding: 6px 10px; font-size: 15px; }
  .top .save { color: var(--pick); font-weight: 600; }
  .top .save:disabled { color: var(--dim); }
  .top .hold { color: var(--dim); border: 1px solid var(--line); border-radius: 14px; padding: 4px 12px; user-select: none; touch-action: none; }
  .stage { flex: 1; display: flex; align-items: center; justify-content: center; overflow: hidden; touch-action: none; }
  .canvas { position: relative; touch-action: none; }
  .shade { position: absolute; inset: 0; background: rgba(0, 0, 0, 0.62); pointer-events: none; }
  .crop { position: absolute; outline: 1px solid rgba(255, 255, 255, 0.9); cursor: move; touch-action: none; }
  .thirds { position: absolute; inset: 0; pointer-events: none;
    background-image: linear-gradient(to right, rgba(255,255,255,.28) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,.28) 1px, transparent 1px);
    background-size: 33.333% 33.333%; background-position: -1px -1px; }
  .thirds.fine { background-size: 10% 10%; }
  .hd { position: absolute; width: 28px; height: 28px; touch-action: none; }
  .hd::after { content: ""; position: absolute; background: #fff; }
  .hd.nw, .hd.ne, .hd.se, .hd.sw { width: 34px; height: 34px; }
  .hd.nw { left: -10px; top: -10px; cursor: nwse-resize; } .hd.nw::after { left: 8px; top: 8px; width: 16px; height: 3px; box-shadow: 0 0 0 0 #fff, -0px 0 #fff; }
  .hd.ne { right: -10px; top: -10px; cursor: nesw-resize; } .hd.ne::after { right: 8px; top: 8px; width: 16px; height: 3px; }
  .hd.se { right: -10px; bottom: -10px; cursor: nwse-resize; } .hd.se::after { right: 8px; bottom: 8px; width: 16px; height: 3px; }
  .hd.sw { left: -10px; bottom: -10px; cursor: nesw-resize; } .hd.sw::after { left: 8px; bottom: 8px; width: 16px; height: 3px; }
  .hd.n { left: calc(50% - 14px); top: -14px; cursor: ns-resize; } .hd.n::after { left: 6px; top: 12px; width: 16px; height: 3px; }
  .hd.s { left: calc(50% - 14px); bottom: -14px; cursor: ns-resize; } .hd.s::after { left: 6px; bottom: 12px; width: 16px; height: 3px; }
  .hd.e { top: calc(50% - 14px); right: -14px; cursor: ew-resize; } .hd.e::after { top: 6px; right: 12px; width: 3px; height: 16px; }
  .hd.w { top: calc(50% - 14px); left: -14px; cursor: ew-resize; } .hd.w::after { top: 6px; left: 12px; width: 3px; height: 16px; }
  .tabs { display: flex; gap: 6px; padding: 8px 12px 0; }
  .tabs button { background: none; border: 1px solid var(--line); border-radius: 14px; padding: 5px 14px; color: var(--dim); font-size: 14px; }
  .tabs button.on { color: var(--fg); border-color: var(--fg); }
  .tabs .reset { margin-left: auto; }
  .panel { padding: 8px 12px calc(env(safe-area-inset-bottom) + 14px); min-height: 150px; }
  .row { display: flex; gap: 8px; align-items: center; margin-top: 6px; }
  .ratios { overflow-x: auto; scrollbar-width: none; }
  .ratios button, .fine button { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 6px 10px; font-size: 13px; white-space: nowrap; }
  .ratios button.on { border-color: var(--fg); }
  .fine { justify-content: center; }
  .turn { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; font-size: 20px; width: 46px; height: 46px; flex: none; }
  .slider { display: block; flex: 1; margin-top: 6px; }
  .slider span { font-size: 13px; color: var(--dim); user-select: none; }
  .slider input { width: 100%; accent-color: var(--fg); height: 28px; }
  .hint { color: var(--dim); font-size: 12px; margin-top: 6px; }
</style>
