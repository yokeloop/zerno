<script lang="ts">
  // Histogram: R, G and B of what the editor shows, 256 steps each, drawn over each other
  // the way Lightroom does (where all three meet it reads grey). The triangles light up
  // when more than 0.1% of the pixels clip to black or to white.
  import type { Histogram } from "../lib/gl/engine";
  let { data, info = "" }: { data: Histogram | null; info?: string } = $props();

  let canvas: HTMLCanvasElement | undefined = $state();
  $effect(() => {
    if (!canvas || !data) return;
    const W = (canvas.width = canvas.clientWidth * devicePixelRatio), H = (canvas.height = canvas.clientHeight * devicePixelRatio);
    const x = canvas.getContext("2d")!;
    x.clearRect(0, 0, W, H);
    // ignore the end bins for the scale, so a clipped sky does not flatten the rest
    let peak = 1;
    for (const ch of [data.r, data.g, data.b]) for (let i = 2; i < 254; i++) peak = Math.max(peak, ch[i]);
    x.globalCompositeOperation = "screen";
    for (const [ch, col] of [[data.r, "rgba(210,70,70,.55)"], [data.g, "rgba(70,190,90,.55)"], [data.b, "rgba(80,120,235,.6)"]] as const) {
      x.beginPath();
      x.moveTo(0, H);
      for (let i = 0; i < 256; i++) x.lineTo((i / 255) * W, H - Math.min(1, Math.sqrt(ch[i] / peak)) * H * 0.95);
      x.lineTo(W, H);
      x.closePath();
      x.fillStyle = col;
      x.fill();
    }
  });
</script>

<div class="h">
  <canvas bind:this={canvas}></canvas>
  <span class={["tri", "l", (data?.lo ?? 0) > 0.001 && "hot"]} title="shadows clipped: {((data?.lo ?? 0) * 100).toFixed(2)}%"></span>
  <span class={["tri", "r", (data?.hi ?? 0) > 0.001 && "hot"]} title="highlights clipped: {((data?.hi ?? 0) * 100).toFixed(2)}%"></span>
  {#if info}<div class="info">{info}</div>{/if}
</div>

<style>
  .h { position: relative; background: var(--bg); border-radius: 8px; padding: 6px 6px 4px; }
  canvas { display: block; width: 100%; height: 96px; }
  .tri { position: absolute; top: 6px; width: 0; height: 0; border: 6px solid transparent; }
  .tri.l { left: 6px; border-top-color: var(--faint); border-left-color: var(--faint); }
  .tri.r { right: 6px; border-top-color: var(--faint); border-right-color: var(--faint); }
  .tri.l.hot { border-top-color: #4a7cff; border-left-color: #4a7cff; }
  .tri.r.hot { border-top-color: #ff5a4a; border-right-color: #ff5a4a; }
  .info { font-size: 11px; color: var(--dim); text-align: center; margin-top: 4px; font-variant-numeric: tabular-nums; }
</style>
