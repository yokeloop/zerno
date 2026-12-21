<script lang="ts">
  // The frame developed with an edit in WebGL (lib/gl/engine.ts), fitted into its box.
  // `crop: false` shows the whole turned and levelled picture (the crop tool draws the
  // rectangle over it); `before` shows the start with the same geometry. Every drawing
  // reports its histogram.
  import { onDestroy, onMount } from "svelte";
  import { geometryOf, NEUTRAL_BASE, NO_EDIT, type Edit } from "../../../src/site/edit";
  import { Engine, type Histogram } from "./gl/engine";
  import { loadLut } from "./looks";
  import type { Frame } from "./types";

  let { frame, edit, crop = true, before = false, shown = $bindable({ w: 0, h: 0 }), onhistogram, onerror }: {
    frame: Frame; edit: Edit; crop?: boolean; before?: boolean; shown?: { w: number; h: number };
    onhistogram?: (h: Histogram) => void; onerror?: (m: string) => void;
  } = $props();

  let box: HTMLDivElement | undefined = $state();
  let boxW = $state(0);
  let boxH = $state(0);
  let engine: Engine | null = null;
  let loaded = $state(false);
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
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      engine!.setBase(img, frame.start ?? NEUTRAL_BASE);
      loaded = true;
    };
    img.onerror = () => onerror?.("the copy of the frame did not load");
    img.src = `/img/${frame.id}-m.jpg?v=${frame.v}`;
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
    frameReq = requestAnimationFrame(async () => {
      const key = e.look && !e.look.key.startsWith("preset:") ? e.look.key : "";
      if (key !== lutKey) {
        lutKey = key;
        engine!.setLut(key ? await loadLut(key) : null);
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
      clearTimeout(histTimer);
      if (onhistogram) histTimer = setTimeout(() => onhistogram!(engine!.histogram(e)), 60);
    });
  });
</script>

<div class="stage" bind:this={box} bind:clientWidth={boxW} bind:clientHeight={boxH}>
  {#if !loaded}<div class="wait">developing…</div>{/if}
</div>

<style>
  .stage { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; overflow: hidden; }
  .stage :global(canvas.gl) { display: block; image-rendering: auto; }
  .wait { position: absolute; color: var(--dim); font-size: 13px; }
</style>
