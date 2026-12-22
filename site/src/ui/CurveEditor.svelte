<script lang="ts">
  // CurveEditor: the tone curve of all channels or of one. A press adds a point or takes the
  // nearest one, a drag moves it, pulled out of the box it goes away. Behind it the histogram.
  import { CHANNELS, curveAt, STRAIGHT, type Channel, type Curves, type Point } from "../../../src/site/edit";
  import type { Histogram } from "../lib/gl/engine";
  let { curve, hist = null, height = 200, input, commit }: { curve: Curves | undefined; hist?: Histogram | null; height?: number; input: (c: Curves) => void; commit: () => void } = $props();

  let ch = $state<Channel>("m");
  let w = $state(260);
  let held = $state(-1);
  let box: SVGSVGElement;
  const TINT: Record<Channel, string> = { m: "#ececec", r: "#e8655c", g: "#62c46b", b: "#6a94f0" };
  const pts = $derived(curve?.[ch] ?? STRAIGHT);
  const line = (p: Point[]) => Array.from({ length: 65 }, (_, i) => `${i ? "L" : "M"}${((i / 64) * w).toFixed(1)} ${((1 - curveAt(p, i / 64)) * height).toFixed(1)}`).join("");
  const bins = $derived.by(() => {
    if (!hist) return "";
    const src = ch === "r" ? hist.r : ch === "b" ? hist.b : hist.g;
    const v = Array.from({ length: 64 }, (_, i) => src[i * 4] + src[i * 4 + 1] + src[i * 4 + 2] + src[i * 4 + 3]);
    const top = [...v].sort((a, b) => b - a)[3] || 1;
    return `M0 ${height}${v.map((n, i) => `L${((i / 63) * w).toFixed(1)} ${(height - Math.min(1, n / top) * height * 0.8).toFixed(1)}`).join("")}L${w} ${height}Z`;
  });
  const put = (p: Point[]) => input({ ...curve, [ch]: p });
  const at = (e: PointerEvent): [number, number] => {
    const r = box.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height];
  };
  const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
  let all: Point[] = [];
  function down(e: PointerEvent) {
    box.setPointerCapture(e.pointerId);
    const [x, y] = at(e);
    let k = -1, best = 26;
    pts.forEach((p, i) => {
      const d = Math.hypot((p[0] - x) * w, (p[1] - y) * height);
      if (d < best) (best = d), (k = i);
    });
    all = pts.map((p) => [p[0], p[1]]);
    if (k < 0 && all.length < 10) {
      const near = all.findIndex((p) => Math.abs(p[0] - x) < 0.03);
      if (near >= 0) k = near;
      else {
        k = all.findIndex((p) => p[0] > x);
        if (k < 0) k = all.length;
        all.splice(k, 0, [clamp(x, 0, 1), clamp(y, 0, 1)]);
        put(all);
      }
    }
    held = k;
  }
  function move(e: PointerEvent) {
    if (held < 0) return;
    const [x, y] = at(e);
    const ends = held === 0 || held === all.length - 1;
    if (!ends && (y > 1.18 || y < -0.18)) {
      put(all.filter((_, i) => i !== held)); // let go out here and the point is gone
      return;
    }
    const lo = held ? all[held - 1][0] + 0.02 : 0, hi = held < all.length - 1 ? all[held + 1][0] - 0.02 : 1;
    all[held] = [+clamp(x, lo, hi).toFixed(3), +clamp(y, 0, 1).toFixed(3)];
    put(all.map((p) => [p[0], p[1]]));
  }
  function up() {
    if (held >= 0) commit();
    held = -1;
  }
</script>

<div class="cv">
  <div class="tabs">
    {#each CHANNELS as c (c)}<button class={[ch === c && "on"]} style:--c={TINT[c]} onclick={() => (ch = c)} aria-label={{ m: "All channels", r: "Red", g: "Green", b: "Blue" }[c]}><i></i>{c === "m" ? "RGB" : c.toUpperCase()}{#if curve?.[c]}<b></b>{/if}</button>{/each}
    <button class="rs" disabled={!curve?.[ch]} onclick={() => (put([[0, 0], [1, 1]]), commit())}>Reset</button>
  </div>
  <div class="box" bind:clientWidth={w} style:height="{height}px">
    <svg bind:this={box} width={w} {height} viewBox="0 0 {w} {height}" onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up} role="application" aria-label="Tone curve">
      <path d={bins} fill="#2b2b2b" />
      {#each [0.25, 0.5, 0.75] as g (g)}<path d="M{g * w} 0V{height}M0 {g * height}H{w}" stroke="#2e2e2e" />{/each}
      <path d="M0 {height}L{w} 0" stroke="#444" stroke-dasharray="3 4" />
      {#each CHANNELS.filter((c) => c !== ch && curve?.[c]) as c (c)}<path d={line(curve![c]!)} fill="none" stroke={TINT[c]} opacity=".35" />{/each}
      <path d={line(pts)} fill="none" stroke={TINT[ch]} stroke-width="2" />
      {#each pts as p, i (i)}<circle cx={p[0] * w} cy={(1 - p[1]) * height} r={held === i ? 8 : 5.5} fill={held === i ? "var(--acc)" : "#151515"} stroke={TINT[ch]} stroke-width="2" />{/each}
    </svg>
  </div>
</div>

<style>
  .cv { display: flex; flex-direction: column; gap: 8px; }
  .tabs { display: flex; gap: 4px; align-items: center; }
  .tabs button { position: relative; height: 34px; padding: 0 11px; border-radius: 8px; border: 0; background: none; color: var(--dim); font-size: 13px; display: inline-flex; align-items: center; gap: 6px; }
  .tabs i { width: 9px; height: 9px; border-radius: 50%; background: var(--c); }
  .tabs .on { background: var(--raised); color: var(--fg); }
  .tabs b { width: 5px; height: 5px; border-radius: 50%; background: var(--acc); }
  .tabs .rs { margin-left: auto; }
  .tabs .rs:disabled { opacity: .3; }
  .box { width: 100%; background: var(--bg); border: 1px solid var(--line); border-radius: 6px; overflow: visible; box-sizing: content-box; margin: 0 -1px; }
  svg { display: block; touch-action: none; cursor: crosshair; overflow: visible; }
</style>
