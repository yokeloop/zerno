<script lang="ts">
  // RulerSlider: the phone's slider. A ruler under the thumb that moves with the finger;
  // the value sits above the centre mark. A tap on the value resets it. `input` follows
  // the finger, `commit` is called once when the finger lifts. `compact` puts the value inside
  // the ruler, one row in all.
  let { label = "", value, min, max, step, show, input, commit, compact = false }: {
    label?: string;
    value: number; min: number; max: number; step: number;
    show: (v: number) => string; input: (v: number) => void; commit: (v: number) => void; compact?: boolean;
  } = $props();

  let w = $state(0);
  // the whole range spans this many px of ruler
  const span = $derived(Math.max(w * 1.6, 400));
  const per = $derived((max - min) / span);
  const offset = $derived(((value - min) / (max - min)) * span);
  const ticks = $derived(Array.from({ length: 41 }, (_, i) => i));

  let drag: { x: number; v: number } | null = null;
  let live = $state<number | null>(null);
  const snap = (v: number) => {
    const s = Math.round(v / step) * step;
    const c = Math.min(max, Math.max(min, s));
    // a little stop at zero
    return Math.abs(c) < (max - min) * 0.012 ? 0 : +c.toFixed(4);
  };
  function down(e: PointerEvent) {
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag = { x: e.clientX, v: value };
  }
  function move(e: PointerEvent) {
    if (!drag) return;
    live = snap(drag.v - (e.clientX - drag.x) * per);
    input(live);
  }
  function up() {
    if (drag && live !== null && live !== drag.v) commit(live);
    drag = null;
    live = null;
  }
</script>

<div class={["rs", compact && "compact"]}>
  <button class="v" onclick={() => commit(0)} title="Tap to reset">{#if label}<span>{label}</span>{/if}<b class={[value !== 0 && "set"]}>{show(value)}</b></button>
  <div class="ruler" bind:clientWidth={w} onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up} role="slider" aria-valuenow={value} aria-valuemin={min} aria-valuemax={max} tabindex="0">
    <div class="strip" style:width="{span}px" style:transform="translateX({w / 2 - offset}px)">
      {#each ticks as t}
        <span class={["t", t % 5 === 0 && "major", t === 20 && "zero"]} style:left="{(t / 40) * span}px"></span>
      {/each}
    </div>
    <div class="mark"></div>
  </div>
</div>

<style>
  .rs { display: flex; flex-direction: column; align-items: center; gap: 4px; }
  .v { background: none; border: 0; display: flex; align-items: baseline; gap: 10px; padding: 2px 8px; }
  .v span { font-size: 12px; color: var(--dim); }
  .v b { font-size: 18px; font-weight: 600; font-variant-numeric: tabular-nums; }
  .v b.set { color: var(--acc); }
  .ruler { position: relative; width: 100%; height: 44px; overflow: hidden; touch-action: none; cursor: ew-resize;
    mask-image: linear-gradient(90deg, transparent, #000 18%, #000 82%, transparent); -webkit-mask-image: linear-gradient(90deg, transparent, #000 18%, #000 82%, transparent); }
  .strip { position: absolute; top: 0; bottom: 0; left: 0; }
  .t { position: absolute; top: 12px; width: 1px; height: 10px; background: var(--faint); }
  .t.major { height: 16px; top: 9px; background: var(--dim); }
  .t.zero { background: var(--fg); height: 20px; top: 7px; }
  .mark { position: absolute; left: 50%; top: 2px; bottom: 2px; width: 2px; margin-left: -1px; background: var(--acc); border-radius: 1px; }
  .compact { position: relative; }
  .compact .v { position: absolute; z-index: 1; top: 0; padding: 0 10px; }
  .compact .v b { font-size: 13px; line-height: 20px; }
  .compact .ruler { height: 48px; }
  .compact .strip { top: 14px; }
  .compact .mark { top: 21px; }
</style>
