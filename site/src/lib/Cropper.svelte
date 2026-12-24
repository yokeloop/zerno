<script lang="ts">
  // The crop rectangle over the whole turned and levelled picture (w × h px on screen,
  // centred in the stage). Drag inside to move it, a corner or a side to size it; with a
  // ratio the rectangle keeps it. `onend` makes the step when the finger lifts.
  import type { Crop } from "../../../src/site/edit";

  let { crop = $bindable(), ratio, w, h, onend }: { crop: Crop | null; ratio: number | null; w: number; h: number; onend: () => void } = $props();

  const FULL: Crop = { l: 0, t: 0, r: 1, b: 1 };
  const rect = $derived(crop ?? FULL);
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
  const setCrop = (r: Crop) => {
    const full = r.l <= 0.0005 && r.t <= 0.0005 && r.r >= 0.9995 && r.b >= 0.9995;
    crop = full ? null : { l: +r.l.toFixed(4), t: +r.t.toFixed(4), r: +r.r.toFixed(4), b: +r.b.toFixed(4) };
  };

  let drag: { h: string; x: number; y: number; r: Crop } | null = null;
  let active = $state(false);
  function grab(hd: string, e: PointerEvent) {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag = { h: hd, x: e.clientX, y: e.clientY, r: { ...rect } };
    active = true;
  }
  function pull(e: PointerEvent) {
    if (!drag) return;
    const dx = (e.clientX - drag.x) / w, dy = (e.clientY - drag.y) / h;
    const s = drag.r, MIN = 0.06;
    let { l, t, r, b } = s;
    if (drag.h === "move") {
      const cw = s.r - s.l, ch = s.b - s.t;
      l = clamp(s.l + dx, 0, 1 - cw);
      t = clamp(s.t + dy, 0, 1 - ch);
      return setCrop({ l, t, r: l + cw, b: t + ch });
    }
    if (drag.h.includes("w")) l = clamp(s.l + dx, 0, s.r - MIN);
    if (drag.h.includes("e")) r = clamp(s.r + dx, s.l + MIN, 1);
    if (drag.h.includes("n")) t = clamp(s.t + dy, 0, s.b - MIN);
    if (drag.h.includes("s")) b = clamp(s.b + dy, s.t + MIN, 1);
    if (ratio) {
      const fq = ratio * (h / w);
      if (drag.h === "n" || drag.h === "s") {
        const cw = (b - t) * fq, cx = (s.l + s.r) / 2;
        l = cx - cw / 2;
        r = cx + cw / 2;
      } else if (drag.h === "e" || drag.h === "w") {
        const ch = (r - l) / fq, cy = (s.t + s.b) / 2;
        t = cy - ch / 2;
        b = cy + ch / 2;
      } else if (drag.h.includes("n")) t = b - (r - l) / fq;
      else b = t + (r - l) / fq;
      if (l < -1e-4 || r > 1 + 1e-4 || t < -1e-4 || b > 1 + 1e-4) return; // the ratio would leave the frame: stop at the edge
    }
    setCrop({ l, t, r, b });
  }
  function drop() {
    if (drag) onend();
    drag = null;
    active = false;
  }
  const pct = (v: number) => `${(v * 100).toFixed(3)}%`;
  const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
</script>

<div class="box" style:width="{w}px" style:height="{h}px" onpointermove={pull} onpointerup={drop} onpointercancel={drop} role="presentation">
  <div class="shade" style:clip-path="polygon(0 0, 100% 0, 100% 100%, 0 100%, 0 0, {pct(rect.l)} {pct(rect.t)}, {pct(rect.l)} {pct(rect.b)}, {pct(rect.r)} {pct(rect.b)}, {pct(rect.r)} {pct(rect.t)}, {pct(rect.l)} {pct(rect.t)})"></div>
  <div class="crop" style:left={pct(rect.l)} style:top={pct(rect.t)} style:width={pct(rect.r - rect.l)} style:height={pct(rect.b - rect.t)} onpointerdown={(e) => grab("move", e)} role="presentation">
    <div class={["thirds", active && "on"]}></div>
    {#each HANDLES as hd (hd)}<div class="hd {hd}" onpointerdown={(e) => grab(hd, e)} role="presentation"></div>{/each}
  </div>
</div>

<style>
  .box { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); touch-action: none; animation: come .2s both; }
  @keyframes come { from { opacity: 0; } }
  .shade { position: absolute; inset: 0; background: rgba(0, 0, 0, .62); pointer-events: none; }
  .crop { position: absolute; outline: 1px solid rgba(255, 255, 255, .9); cursor: move; touch-action: none; }
  .thirds { position: absolute; inset: 0; pointer-events: none; opacity: .5;
    background-image: linear-gradient(to right, rgba(255,255,255,.35) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,.35) 1px, transparent 1px);
    background-size: 33.333% 33.333%; background-position: -1px -1px; }
  .thirds.on { opacity: 1; }
  /* the mark stands on the line, the finger's room reaches --o around it: 30 px for a mouse, 44 for a finger */
  .hd { --o: 12px; position: absolute; width: calc(var(--o) * 2 + 6px); height: calc(var(--o) * 2 + 6px); touch-action: none; }
  @media (pointer: coarse) { .hd { --o: 19px; } }
  .hd::after, .hd::before { position: absolute; background: #fff; }
  .hd::after { content: ""; }
  .hd:is(.nw, .ne, .se, .sw)::after { width: 16px; height: 3px; }
  .hd:is(.nw, .ne, .se, .sw)::before { content: ""; width: 3px; height: 16px; }
  .nw, .sw { left: calc(var(--o) * -1); } .ne, .se { right: calc(var(--o) * -1); }
  .nw, .ne { top: calc(var(--o) * -1); } .sw, .se { bottom: calc(var(--o) * -1); }
  :is(.nw, .sw)::after, :is(.nw, .sw)::before { left: calc(var(--o) - 2px); } :is(.ne, .se)::after, :is(.ne, .se)::before { right: calc(var(--o) - 2px); }
  :is(.nw, .ne)::after, :is(.nw, .ne)::before { top: calc(var(--o) - 2px); } :is(.sw, .se)::after, :is(.sw, .se)::before { bottom: calc(var(--o) - 2px); }
  .nw, .se { cursor: nwse-resize; } .ne, .sw { cursor: nesw-resize; }
  .n, .s { left: calc(50% - var(--o) - 3px); cursor: ns-resize; } .e, .w { top: calc(50% - var(--o) - 3px); cursor: ew-resize; }
  .n { top: calc(var(--o) * -1 - 3px); } .s { bottom: calc(var(--o) * -1 - 3px); } .e { right: calc(var(--o) * -1 - 3px); } .w { left: calc(var(--o) * -1 - 3px); }
  :is(.n, .s)::after { left: calc(50% - 8px); width: 16px; height: 3px; } :is(.e, .w)::after { top: calc(50% - 8px); width: 3px; height: 16px; }
  .n::after { top: calc(var(--o) + 1px); } .s::after { bottom: calc(var(--o) + 1px); } .e::after { right: calc(var(--o) + 1px); } .w::after { left: calc(var(--o) + 1px); }
</style>
