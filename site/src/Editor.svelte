<script lang="ts">
  // The photographer's edit of one frame, drawn in WebGL over OmaRAW's base copy.
  // Phone: the picture on top, then the tools: Light, Color, Effects (a chip per
  // control and the ruler), Crop, Filters, Presets, History. Desktop: the picture in the
  // middle, presets and history on the left, histogram and Lightroom's sliders on the right.
  // Every finished gesture is a step: it goes to the site at once and the agent renders
  // the frame from the RAF when asked to.
  import { onMount, untrack } from "svelte";
  import { cubicOut } from "svelte/easing";
  import { fade, fly } from "svelte/transition";
  import { motion } from "./lib/motion";
  import { CONTROLS, describe, lookName, normalize, NO_EDIT, SECTIONS, show, type Control, type Edit, type Tone } from "../../src/site/edit";
  import { history, saveEdit } from "./lib/api.svelte";
  import Cropper from "./lib/Cropper.svelte";
  import type { Histogram as H } from "./lib/gl/engine";
  import { looks, type LookInfo } from "./lib/looks";
  import { lookThumbs } from "./lib/thumbs";
  import { clipboard, PRESETS, type Preset } from "./lib/presets.svelte";
  import Stage from "./lib/Stage.svelte";
  import type { Frame, Step, Version } from "./lib/types";
  import Button from "./ui/Button.svelte";
  import FilterTile from "./ui/FilterTile.svelte";
  import Histogram from "./ui/Histogram.svelte";
  import HistoryStep from "./ui/HistoryStep.svelte";
  import IconButton from "./ui/IconButton.svelte";
  import PropChip from "./ui/PropChip.svelte";
  import RulerSlider from "./ui/RulerSlider.svelte";
  import Segmented from "./ui/Segmented.svelte";
  import SliderRow from "./ui/SliderRow.svelte";

  let { frame, done }: { frame: Frame; done: () => void } = $props();

  // the crop is 4:5 upright unless the photographer chose another (2026-12-21)
  const FOUR_FIVE = 4 / 5;

  /** The largest rectangle of a pixel ratio inside the turned frame, centred. */
  function centred(q: number, turn: number): Edit["crop"] {
    const [W, H] = turn % 2 ? [frame.h, frame.w] : [frame.w, frame.h];
    const fq = q * (H / W);
    let w = 1, h = w / fq;
    if (h > 1) (h = 1), (w = fq);
    const l = (1 - w) / 2, t = (1 - h) / 2;
    return w >= 0.9995 && h >= 0.9995 ? null : { l: +l.toFixed(4), t: +t.toFixed(4), r: +(l + w).toFixed(4), b: +(t + h).toFixed(4) };
  }

  const saved = untrack(() => normalize($state.snapshot(frame.edit) as Edit | null));
  const fresh = untrack(() => frame.edit === null);
  let draft = $state<Edit>(untrack(() => (fresh ? { ...saved, crop: centred(FOUR_FIVE, 0) } : structuredClone(saved))));
  let committed = structuredClone(saved);
  let ratio = $state<number | null>(untrack(() => (fresh ? FOUR_FIVE : null)));

  let wide = $state(innerWidth >= 900);
  let tool = $state<"light" | "color" | "effects" | "crop" | "filters" | "presets" | "history">("light");
  let prop = $state<Tone>("exposure");
  let before = $state(false);
  let hist = $state<H | null>(null);
  let error = $state("");
  let shown = $state({ w: 0, h: 0 });
  let open = $state<Record<string, boolean>>({ light: true, color: true, effects: true });
  let off = $state<Record<string, boolean>>({});
  let leftTab = $state<"presets" | "history">("history");
  let allLooks = $state<LookInfo[]>([]);
  let steps = $state<Step[]>([]);
  let versions = $state<Version[]>([]);
  // this session's states for undo and redo
  let undo: Edit[] = [];
  let redo: Edit[] = [];

  onMount(() => {
    looks().then((l) => (allLooks = l));
    history(frame.id).then((h) => ((steps = h.steps), (versions = h.versions))).catch(() => {});
    document.body.style.overflow = "hidden";
    const resize = () => (wide = innerWidth >= 900);
    const key = (e: KeyboardEvent) => {
      if ((e.target as Element)?.tagName === "INPUT") return;
      if (e.key === "Escape") done();
      else if (e.key === "\\") before = true;
      else if (e.key === "r" && !e.ctrlKey && !e.metaKey) tool = tool === "crop" ? "light" : "crop";
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") (e.preventDefault(), e.shiftKey ? doRedo() : doUndo());
    };
    const keyup = (e: KeyboardEvent) => e.key === "\\" && (before = false);
    addEventListener("resize", resize);
    addEventListener("keydown", key);
    addEventListener("keyup", keyup);
    return () => {
      removeEventListener("resize", resize);
      removeEventListener("keydown", key);
      removeEventListener("keyup", keyup);
      document.body.style.overflow = "";
    };
  });

  // what the picture shows: the draft without the sections switched off
  const view = $derived.by(() => {
    const e = { ...draft } as Edit;
    for (const c of CONTROLS) if (off[c.section]) (e as any)[c.key] = 0;
    return e;
  });

  function record(e: Edit, label: string) {
    frame.edit = e;
    frame.edit_state = "pending";
    saveEdit(frame.id, e, label);
    steps = [{ n: (steps[0]?.n ?? 0) + 1, label, at: new Date().toISOString(), edit: e }, ...steps];
  }

  /** A finished gesture: one step of the history, sent at once. */
  function commit(label?: string) {
    const e = structuredClone($state.snapshot(draft)) as Edit;
    if (JSON.stringify(e) === JSON.stringify(committed)) return;
    const text = label ?? describe(committed, e);
    undo.push(committed);
    redo = [];
    committed = e;
    record(e, text);
  }
  function restore(e: Edit, label: string) {
    draft = structuredClone(e);
    commit(label);
  }
  function doUndo() {
    const e = undo.pop();
    if (!e) return;
    redo.push(committed);
    draft = structuredClone(e);
    committed = structuredClone(e);
    record(e, "Undo");
  }
  function doRedo() {
    const e = redo.pop();
    if (!e) return;
    undo.push(committed);
    draft = structuredClone(e);
    committed = structuredClone(e);
    record(e, "Redo");
  }

  const set = (k: Tone, v: number) => ((draft as any)[k] = v);
  const cur = $derived(CONTROLS.find((c) => c.key === prop)!);
  const control = (k: Tone) => CONTROLS.find((c) => c.key === k)!;
  const showOf = (c: Control) => (v: number) => show(c.key, v, frame.start?.temp);

  function resetAll() {
    draft = { ...NO_EDIT, crop: centred(FOUR_FIVE, 0) };
    ratio = FOUR_FIVE;
    commit("Reset");
  }
  function resetSection(s: Control["section"]) {
    for (const c of CONTROLS) if (c.section === s) (draft as any)[c.key] = 0;
    commit(`Reset ${s}`);
  }

  function pickLook(l: LookInfo | null) {
    draft.look = l ? { key: l.key, amount: draft.look?.key === l.key ? draft.look.amount : 100 } : null;
    commit(l ? `Filter ${l.name}` : "Filter off");
  }
  function applyPreset(p: Preset) {
    // a preset sets what it names and leaves the geometry alone
    const e = { ...normalize({ ...NO_EDIT, ...p.edit }), turn: draft.turn, angle: draft.angle, crop: draft.crop };
    if (p.wb && frame.start) e.temp = Math.round(Math.min(4000, Math.max(-4000, p.wb - frame.start.temp + (p.edit.temp ?? 0))) / 50) * 50;
    draft = e;
    commit(`Preset ${p.name}`);
  }
  function copySettings() {
    const { turn, angle, crop, ...rest } = $state.snapshot(draft) as Edit;
    clipboard.edit = rest;
    clipboard.from = frame.id;
  }
  function pasteSettings() {
    if (!clipboard.edit) return;
    draft = { ...draft, ...structuredClone($state.snapshot(clipboard.edit)) };
    commit(`Paste settings from #${clipboard.from}`);
  }

  // the tiles show the frame through each film table, with the edit as it was when they were drawn
  let thumbs = $state<Record<string, string>>({});
  let thumbsFor = "";
  $effect(() => {
    if (!(wide || tool === "filters") || !allLooks.length) return;
    const { look, ...rest } = $state.snapshot(draft) as Edit;
    const key = JSON.stringify(rest);
    if (key === thumbsFor) return;
    const t = setTimeout(() => {
      thumbsFor = key;
      lookThumbs(frame, { ...rest, look: null } as Edit, allLooks).then((x) => (thumbs = x)).catch(() => {});
    }, 600);
    return () => clearTimeout(t);
  });

  const lookInfo = $derived(allLooks.find((l) => l.key === draft.look?.key));
  const groups = $derived([...new Set(allLooks.map((l) => l.group))]);
  let group = $state("Fujifilm");
  const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  /** "v2 · rendered 14:05" over the step a version was rendered from */
  function markOf(s: Step): string {
    const v = versions.find((x) => JSON.stringify(x.edit) === JSON.stringify(s.edit));
    return v ? `v${versions.length - versions.indexOf(v)} · rendered ${time(v.at)}` : "";
  }
  const changedIn = (s: Control["section"]) => CONTROLS.some((c) => c.section === s && draft[c.key] !== 0);
  const PHONE_TOOLS = [
    { key: "light", label: "Light" }, { key: "color", label: "Color" }, { key: "effects", label: "Effects" },
    { key: "crop", label: "Crop" }, { key: "filters", label: "Filters" }, { key: "presets", label: "Presets" }, { key: "history", label: "History" },
  ] as const;
  $effect(() => {
    // the chips of a section start at its first control
    if (tool === "light" || tool === "color" || tool === "effects") {
      const t = tool;
      untrack(() => {
        if (control(prop).section !== t) prop = CONTROLS.find((c) => c.section === t)!.key;
      });
    }
  });
  const RATIOS = [["Free", null], ["4:5", 4 / 5], ["1:1", 1], ["5:4", 5 / 4], ["3:2", 3 / 2], ["2:3", 2 / 3], ["16:9", 16 / 9]] as const;
  function pickRatio(name: string, q: number | null) {
    ratio = q;
    if (q) draft.crop = centred(q, draft.turn);
    commit(`Crop ${name}`);
  }
  function turn(d: 1 | 3) {
    draft.turn = (draft.turn + d) % 4;
    if (ratio) draft.crop = centred(ratio, draft.turn);
    else draft.crop = null;
    commit(d === 1 ? "Rotate right" : "Rotate left");
  }
</script>

{#snippet picture()}
  <div class="pic">
    <Stage {frame} edit={view} crop={tool !== "crop"} {before} bind:shown onhistogram={(h) => (hist = h)} onerror={(m) => (error = m)} />
    {#if tool === "crop" && !before && shown.w}
      <Cropper bind:crop={draft.crop} {ratio} w={shown.w} h={shown.h} onend={() => commit()} />
    {/if}
    {#if error}<div class="err">{error}</div>{/if}
    {#if lookInfo && !lookInfo.file}<div class="note">{lookInfo.name}: only the render from the RAF shows this filter</div>{/if}
  </div>
{/snippet}

{#snippet cropTools()}
  <div class="crop-tools">
    <div class="ratios">
      {#each RATIOS as [name, q] (name)}
        <button class={["ratio", ratio === q && "on"]} onclick={() => pickRatio(name, q)}>{name}</button>
      {/each}
    </div>
    <div class="turns">
      <IconButton label="Turn left" onclick={() => turn(3)}>↺</IconButton>
      <div class="level">
        <RulerSlider value={draft.angle} min={-15} max={15} step={0.1} show={(v) => `${v > 0 ? "+" : ""}${v.toFixed(1)}°`} input={(v) => (draft.angle = v)} commit={(v) => ((draft.angle = v), commit())} />
      </div>
      <IconButton label="Turn right" onclick={() => turn(1)}>↻</IconButton>
    </div>
  </div>
{/snippet}

{#snippet filterTiles()}
  <div class="groups">
    {#each groups as g}<button class={["grp", group === g && "on"]} onclick={() => (group = g)}>{g}</button>{/each}
  </div>
  <div class="tiles">
    <FilterTile name="None" src={thumbs[""] ?? `/img/${frame.id}-s.jpg?v=${frame.v}`} on={!draft.look} onclick={() => pickLook(null)} />
    {#each allLooks.filter((l) => l.group === group) as l (l.key)}
      <FilterTile name={l.name} src={l.file ? (thumbs[l.key] ?? `/img/${frame.id}-s.jpg?v=${frame.v}`) : null} on={draft.look?.key === l.key} onclick={() => pickLook(l)} />
    {/each}
  </div>
  {#if draft.look}
    <div class="amount">
      <span class="muted">{lookInfo?.name ?? lookName(draft.look.key)}</span>
      <input type="range" min="0" max="200" step="1" value={draft.look.amount}
        oninput={(e) => (draft.look = { ...draft.look!, amount: Number((e.currentTarget as HTMLInputElement).value) })} onchange={() => commit()} />
      <span>{draft.look.amount}</span>
    </div>
  {/if}
{/snippet}

{#snippet presetList()}
  <div class="clip">
    <Button small onclick={copySettings}>Copy settings</Button>
    <Button small kind={clipboard.edit && clipboard.from !== frame.id ? "primary" : "secondary"} disabled={!clipboard.edit || clipboard.from === frame.id} onclick={pasteSettings}>
      Paste{clipboard.from ? ` from #${clipboard.from}` : ""}
    </Button>
  </div>
  {#each [...new Set(PRESETS.map((p) => p.group))] as g}
    <div class="caps pg">{g}</div>
    {#each PRESETS.filter((p) => p.group === g) as p (p.name)}
      <button class="preset" onclick={() => applyPreset(p)}><b>{p.name}</b>{#if p.note}<span class="muted">{p.note}</span>{/if}</button>
    {/each}
  {/each}
{/snippet}

{#snippet historyList()}
  {#if versions.length}<div class="caps pg">Versions</div>{/if}
  {#each versions as v, i (v.rv)}
    <button class="preset" onclick={() => restore(v.edit, `Back to v${versions.length - i}`)}><b>v{versions.length - i}</b><span class="muted">rendered {time(v.at)}</span></button>
  {/each}
  <div class="caps pg">History</div>
  {#each steps as s, i (s.n)}
    <HistoryStep label={s.label} at={time(s.at)} current={i === 0} mark={markOf(s)} onclick={() => restore(s.edit, `Back to: ${s.label}`)} />
  {/each}
  {#if !steps.length}<div class="muted small">No steps yet.</div>{/if}
{/snippet}

<div class={["ed", wide ? "wide" : "phone"]} in:fade={{ duration: motion(180) }}>
  {#if wide}
    <aside class="left">
      <Segmented options={[{ key: "presets", label: "Presets" }, { key: "history", label: "History" }]} bind:value={leftTab} />
      <div class="scroll">
        {#if leftTab === "presets"}{@render presetList()}{:else}{@render historyList()}{/if}
      </div>
    </aside>
    <main class="center">
      <div class="bar">
        <Button kind="ghost" small onclick={done}>‹ Back</Button>
        <span class="muted small">{frame.file} · #{frame.id}</span>
        <div class="acts">
          <IconButton label="Undo (Ctrl+Z)" onclick={doUndo}>↶</IconButton>
          <IconButton label="Redo (Ctrl+Shift+Z)" onclick={doRedo}>↷</IconButton>
          <IconButton label="Crop (R)" on={tool === "crop"} onclick={() => (tool = tool === "crop" ? "light" : "crop")}>⛶</IconButton>
          <button class="hold" onpointerdown={() => (before = true)} onpointerup={() => (before = false)} onpointerleave={() => (before = false)}>Before \</button>
          <Button kind="primary" small onclick={done}>Done</Button>
        </div>
      </div>
      <div class="frame">{@render picture()}</div>
      {#if tool === "crop"}<div class="under">{@render cropTools()}</div>{/if}
    </main>
    <aside class="right">
      <Histogram data={hist} info={frame.shot ?? ""} />
      <div class="scroll">
        <div class="sect">
          <div class="head"><span>Filter</span></div>
          {@render filterTiles()}
        </div>
        {#each SECTIONS as s (s.key)}
          <div class="sect">
            <div class="head">
              <button class="fold" onclick={() => (open[s.key] = !open[s.key])}>{open[s.key] ? "▾" : "▸"} {s.label}</button>
              <button class={["eye", off[s.key] && "shut"]} title="Show the frame without this section" onclick={() => (off[s.key] = !off[s.key])}>{off[s.key] ? "◌" : "◉"}</button>
              {#if changedIn(s.key)}<button class="rs" onclick={() => resetSection(s.key)}>Reset</button>{/if}
            </div>
            {#if open[s.key]}
              {#each CONTROLS.filter((c) => c.section === s.key) as c (c.key)}
                <SliderRow label={c.label} value={draft[c.key]} min={c.min} max={c.max} step={c.step} track={c.track} show={showOf(c)}
                  input={(v) => set(c.key, v)} commit={(v) => (set(c.key, v), commit())} />
              {/each}
            {/if}
          </div>
        {/each}
        <div class="foot"><Button kind="ghost" small onclick={resetAll}>Reset all</Button></div>
      </div>
    </aside>
  {:else}
    <div class="ptop">
      <button class="txt" onclick={done} aria-label="Back">‹</button>
      <div class="acts">
        <IconButton label="Undo" onclick={doUndo}>↶</IconButton>
        <IconButton label="Redo" onclick={doRedo}>↷</IconButton>
        <button class="hold" onpointerdown={() => (before = true)} onpointerup={() => (before = false)} onpointercancel={() => (before = false)} onpointerleave={() => (before = false)}>Before</button>
      </div>
      <button class="txt done" onclick={done}>Done</button>
    </div>
    <div class="frame">{@render picture()}</div>
    <div class="tools" in:fly={{ y: 80, duration: motion(240), easing: cubicOut }}>
      {#if tool === "light" || tool === "color" || tool === "effects"}
        <div class="chips">
          {#each CONTROLS.filter((x) => x.section === tool) as x (x.key)}
            <PropChip label={x.label} changed={draft[x.key] !== 0} on={prop === x.key} onclick={() => (prop = x.key)} />
          {/each}
        </div>
        <RulerSlider value={draft[cur.key]} min={cur.min} max={cur.max} step={cur.step} show={showOf(cur)} input={(v) => set(cur.key, v)} commit={(v) => (set(cur.key, v), commit())} />
      {:else if tool === "crop"}
        {@render cropTools()}
      {:else if tool === "filters"}
        {@render filterTiles()}
      {:else if tool === "presets"}
        <div class="list">{@render presetList()}</div>
      {:else}
        <div class="list">{@render historyList()}</div>
      {/if}
    </div>
    <nav class="ptabs">
      {#each PHONE_TOOLS as t (t.key)}
        <button class={[tool === t.key && "on"]} onclick={() => (tool = t.key)}>{t.label}</button>
      {/each}
    </nav>
  {/if}
</div>

<style>
  .ed { position: fixed; inset: 0; background: #0b0b0b; z-index: 30; }
  .pic { position: absolute; inset: 0; }
  .err, .note { position: absolute; left: 50%; bottom: 8px; transform: translateX(-50%); background: rgba(0, 0, 0, .7); padding: 4px 10px; border-radius: 10px; font-size: 12px; white-space: nowrap; }
  .err { color: var(--rej); top: 8px; bottom: auto; }
  .small { font-size: 12px; }
  .hold { background: none; border: 1px solid var(--line); border-radius: 14px; padding: 4px 12px; font-size: 13px; color: var(--dim); user-select: none; touch-action: none; }
  .hold:active { color: var(--fg); border-color: var(--fg); }

  /* desktop */
  .wide { display: grid; grid-template-columns: 260px 1fr 320px; }
  .left, .right { background: var(--panel); display: flex; flex-direction: column; min-height: 0; padding: 10px; gap: 10px; }
  .left { border-right: 1px solid var(--hair); }
  .right { border-left: 1px solid var(--hair); }
  .scroll { overflow: auto; flex: 1; min-height: 0; }
  .center { display: flex; flex-direction: column; min-width: 0; }
  .bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 10px; }
  .acts { display: flex; align-items: center; gap: 4px; }
  .wide .frame { position: relative; flex: 1; margin: 8px 16px 16px; }
  .under { padding: 0 16px 14px; max-width: 640px; margin: 0 auto; width: 100%; }
  .sect { border-top: 1px solid var(--hair); padding: 8px 0; }
  .head { display: flex; align-items: center; gap: 6px; margin-bottom: 4px; }
  .head > span { font-weight: 600; font-size: 13px; }
  .fold { background: none; border: 0; padding: 0; font-weight: 600; font-size: 13px; flex: 1; text-align: left; }
  .eye { background: none; border: 0; color: var(--dim); font-size: 13px; }
  .eye.shut { color: var(--acc); }
  .rs { background: none; border: 0; color: var(--dim); font-size: 12px; }
  .foot { padding: 8px 0; text-align: right; }

  /* phone */
  .phone { display: flex; flex-direction: column; }
  .ptop { display: flex; align-items: center; justify-content: space-between; padding: calc(env(safe-area-inset-top) + 4px) 6px 4px; }
  .txt { background: none; border: 0; font-size: 16px; padding: 8px 12px; }
  .txt.done { color: var(--acc); font-weight: 600; }
  .phone .frame { position: relative; flex: 1; min-height: 0; margin: 4px 8px; }
  .tools { padding: 8px 10px 4px; min-height: 132px; max-height: 42vh; overflow: auto; }
  .chips { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; padding-bottom: 8px; }
  .chips::-webkit-scrollbar { display: none; }
  .ptabs { display: flex; overflow-x: auto; scrollbar-width: none; border-top: 1px solid var(--hair); padding: 4px 4px calc(env(safe-area-inset-bottom) + 6px); }
  .ptabs::-webkit-scrollbar { display: none; }
  .ptabs button { flex: none; background: none; border: 0; padding: 8px 12px; font-size: 13px; color: var(--dim); }
  .ptabs button.on { color: var(--acc); }
  .list { padding-bottom: 8px; }

  /* shared tools */
  .crop-tools { display: flex; flex-direction: column; gap: 8px; }
  .ratios { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; }
  .ratios::-webkit-scrollbar { display: none; }
  .ratio { flex: none; background: none; border: 1px solid var(--line); border-radius: 8px; padding: 6px 10px; font-size: 13px; }
  .ratio.on { border-color: var(--acc); color: var(--acc); }
  .turns { display: flex; align-items: center; gap: 6px; }
  .level { flex: 1; min-width: 0; }
  .groups { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; margin-bottom: 8px; }
  .groups::-webkit-scrollbar { display: none; }
  .grp { flex: none; background: none; border: 0; padding: 4px 8px; font-size: 12px; color: var(--dim); border-radius: 12px; }
  .grp.on { background: var(--raised); color: var(--fg); }
  .tiles { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; padding: 2px 2px 6px; }
  .tiles::-webkit-scrollbar { display: none; }
  .wide .tiles { flex-wrap: wrap; overflow: visible; }
  .amount { display: grid; grid-template-columns: auto 1fr 36px; gap: 8px; align-items: center; font-size: 12px; margin-top: 6px; }
  .amount input { accent-color: var(--acc); }
  .clip { display: flex; gap: 6px; margin-bottom: 8px; }
  .pg { margin: 10px 0 4px; }
  .preset { display: flex; flex-direction: column; align-items: flex-start; width: 100%; background: none; border: 0; padding: 6px 8px; border-radius: 6px; text-align: left; }
  .preset:hover { background: var(--raised); }
  .preset b { font-weight: 500; font-size: 13px; }
  .preset span { font-size: 11px; }
</style>
