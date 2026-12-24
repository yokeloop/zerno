<script lang="ts">
  // SliderRow: Lightroom's slider on the desktop. The label on the left, the value on the
  // right (type a number and Enter), a thin track with its colour gradient underneath.
  // Double-click the label or the thumb to reset. `input` follows the drag, `commit` is
  // called once when the drag ends, which makes one step of the history. `line`: the phone's
  // row, all in one line, so a whole section fits under the picture.
  let { line = false, reset = 0, label, value, min, max, step, track, show, input, commit }: {
    line?: boolean; /** where a double-click takes it */ reset?: number; label: string; value: number; min: number; max: number; step: number; track: string;
    show: (v: number) => string; input: (v: number) => void; commit: (v: number) => void;
  } = $props();

  let typing = $state<string | null>(null);
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  function typed() {
    if (typing === null) return;
    const v = Number(typing.replace("−", "-").replace(",", "."));
    typing = null;
    if (Number.isFinite(v)) commit(clamp(v));
  }
</script>

<div class={["row", line && "line"]}>
  <button class="label" ondblclick={() => commit(reset)} title="Double-click to reset">{label}</button>
  <input class="val" value={typing ?? show(value)} onfocus={(e) => (typing = show(value), (e.currentTarget as HTMLInputElement).select())}
    oninput={(e) => (typing = (e.currentTarget as HTMLInputElement).value)} onblur={typed} onkeydown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()} />
  <input class="sl" type="range" {min} {max} {step} {value} style:--trk={track}
    oninput={(e) => input(Number((e.currentTarget as HTMLInputElement).value))}
    onchange={(e) => commit(Number((e.currentTarget as HTMLInputElement).value))} onpointerup={(e) => (e.currentTarget as HTMLElement).blur()}
    ondblclick={() => commit(reset)} />
</div>

<style>
  .row { display: grid; grid-template-columns: 1fr 64px; align-items: center; row-gap: 2px; padding: 3px 0; }
  .label { text-align: left; background: none; border: 0; padding: 0; color: var(--dim); font-size: 13px; }
  .label { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .label:hover { color: var(--fg); }
  .val { width: 64px; text-align: right; background: none; border: 1px solid transparent; border-radius: 4px; padding: 1px 4px; font-size: 13px; font-variant-numeric: tabular-nums; }
  .val:hover, .val:focus { border-color: var(--line); outline: none; }
  .sl { grid-column: 1 / 3; -webkit-appearance: none; appearance: none; width: 100%; height: 16px; background: transparent; margin: 0; }
  .sl::-webkit-slider-runnable-track { height: 3px; border-radius: 2px; background: var(--trk); }
  .sl::-moz-range-track { height: 3px; border-radius: 2px; background: var(--trk); }
  .sl::-webkit-slider-thumb { -webkit-appearance: none; width: 12px; height: 12px; border-radius: 50%; background: #d9d9d9; margin-top: -4.5px; box-shadow: 0 0 0 2px #1b1b1b; }
  .sl::-moz-range-thumb { width: 12px; height: 12px; border-radius: 50%; background: #d9d9d9; border: 2px solid #1b1b1b; }
  .line { grid-template-columns: var(--label, 94px) 1fr 54px; column-gap: 10px; height: 42px; padding: 0; }
  .line .label { grid-row: 1; height: 42px; font-size: 15px; touch-action: manipulation; }
  .line .val { grid-row: 1; grid-column: 3; width: 54px; padding: 1px 0; font-size: 15px; }
  .line .sl { grid-row: 1; grid-column: 2; height: 42px; touch-action: pan-y; }
  .line .sl::-webkit-slider-thumb { width: 24px; height: 24px; margin-top: -10.5px; box-shadow: 0 0 0 3px #000; }
  .line .sl::-moz-range-thumb { width: 24px; height: 24px; border: 3px solid #000; }
</style>
