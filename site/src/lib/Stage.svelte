<script lang="ts">
  // The frame developed with an edit in WebGL (lib/gl/engine.ts), fitted into its box.
  // `crop: false` shows the whole turned and levelled picture (the crop tool draws the
  // rectangle over it); `before` shows the start with the same geometry. Every drawing
  // reports its histogram.
  import { onDestroy, onMount } from "svelte";
  import { geometryOf, NEUTRAL_BASE, NO_EDIT, type Edit } from "../../../src/site/edit";
  import { Engine, type Histogram } from "./gl/engine";
  import { loadLut } from "./looks";
  import { unpacked } from "./unpack";
  import type { Frame } from "./types";

  let { frame, edit, crop = true, before = false, shown = $bindable({ w: 0, h: 0 }), busy, onhistogram, onerror, ondrawn }: {
    frame: Frame; edit: Edit; crop?: boolean; before?: boolean; shown?: { w: number; h: number }; /** the picture is moving under the finger */ busy?: () => boolean;
    onhistogram?: (h: Histogram) => void; onerror?: (m: string) => void; /** the picture of this frame is on the canvas */ ondrawn?: (id: number) => void;
  } = $props();

  let box: HTMLDivElement | undefined = $state();
  let boxW = $state(0);
  let boxH = $state(0);
  let engine: Engine | null = null;
  // the frame whose copy the engine holds; while the next one loads the last picture stays
  let held = $state(0);
  const loaded = $derived(held === frame.id);
  let lutKey = "";

  onMount(() => {
    try {
      engine = new Engine();
    } catch (e) {
      onerror?.((e as Error).message);
      return;
    }
    const c = engine.canvas;
    c.className = "gl";
    box!.appendChild(c);
    live = true;
  });
  // one engine for the whole walk: only the base copy changes with the frame
  let live = $state(false);
  $effect(() => {
    if (!live) return;
    const f = frame;
    let gone = false, t: ReturnType<typeof setTimeout>;
    const load = async () => {
      // the hand first: a frame flicked past is never developed, a new one waits for the finger
      if (busy?.()) return void (t = setTimeout(load, 60));
      try {
        const base = await unpacked(f);
        if (gone) return;
        engine!.setBase(base, f.start ?? NEUTRAL_BASE);
        onerror?.("");
        held = f.id;
      } catch {
        if (!gone) onerror?.("the copy of the frame did not load");
      }
    };
    t = setTimeout(load, busy && held ? 70 : 0);
    return () => ((gone = true), clearTimeout(t));
  });
  onDestroy(() => engine?.destroy());

  const shownEdit = $derived<Edit>(before ? geometryOf(edit) : crop ? edit : { ...edit, crop: null });

  let frameReq = 0;
  let histTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    const e = $state.snapshot(shownEdit) as Edit;
    const w = boxW, h = boxH;
    if (!loaded || !engine || !w || !h) return;
    cancelAnimationFrame(frameReq);
    const req = (frameReq = requestAnimationFrame(async () => {
      const key = e.look && !e.look.key.startsWith("preset:") ? e.look.key : "";
      if (key !== lutKey) {
        const lut = key ? await loadLut(key) : null;
        if (req !== frameReq) return; // a newer drawing is on its way
        lutKey = key;
        engine!.setLut(lut);
      }
      // the drawing is as large as the box in device pixels, never larger than the copy
      const dpr = Math.min(devicePixelRatio || 1, 2);
      const probe = engine!.outputSize(e);
      const fit = Math.min(w / probe.w, h / probe.h);
      const out = engine!.render(e, { edge: Math.ceil(Math.max(probe.w, probe.h) * fit * dpr) });
      const c = engine!.canvas;
      const dw = (out.w / dpr), dh = (out.h / dpr);
      const k = Math.min(w / dw, h / dh);
      c.style.width = `${dw * k}px`;
      c.style.height = `${dh * k}px`;
      shown = { w: dw * k, h: dh * k };
      ondrawn?.(held);
      clearTimeout(histTimer);
      if (onhistogram) histTimer = setTimeout(() => onhistogram!(engine!.histogram(e)), 60);
    }));
  });
</script>

<div class="stage" bind:this={box} bind:clientWidth={boxW} bind:clientHeight={boxH}>
  {#if !held}<div class="wait">developing…</div>{/if}
</div>

<style>
  .stage { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; overflow: hidden; }
  .stage :global(canvas.gl) { display: block; image-rendering: auto; }
  .wait { position: absolute; color: var(--dim); font-size: 13px; }
</style>
