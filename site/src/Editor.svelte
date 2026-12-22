<script lang="ts">
  // The frame's one screen: the photographer's edit drawn in WebGL over OmaRAW's base copy,
  // the decision (reject, stars, pick) and the way to the next frame, all in one place.
  // Phone: the picture, the decisions, one tool at a time over the tabs; the film strip comes
  // and goes with its button. Desktop: presets and history on the left, the picture with the
  // strip under it, histogram and tools on the right.
  // Every finished gesture is a step: it goes to the site at once and the agent renders the
  // frame from the RAF when asked to. Until something is touched the render itself is shown.
  import { onMount, untrack } from "svelte";
  import { cubicOut } from "svelte/easing";
  import { fade, fly } from "svelte/transition";
  import { motion } from "./lib/motion";
  import { CALIB, CALIB_NAMES, COLOR_NAMES, CONTROLS, describe, isZone, lookName, normalize, NO_EDIT, SECTIONS, settingsOf, show, styles, withSettings, ZONE_KEYS, type CalibKey, type Color, type Control, type Curves, type Edit, type Tone } from "../../src/site/edit";
  import { decide, history, saveEdit } from "./lib/api.svelte";
  import Cropper from "./lib/Cropper.svelte";
  import type { Histogram as H } from "./lib/gl/engine";
  import { ICONS } from "./lib/icons";
  import { looks, type LookInfo } from "./lib/looks";
  import { drawTiles } from "./lib/thumbs";
  import { clipboard, PRESETS, withPreset, type Preset } from "./lib/presets.svelte";
  import Stage from "./lib/Stage.svelte";
  import type { Frame, Step, Version } from "./lib/types";
  import Review from "./Review.svelte";
  import Button from "./ui/Button.svelte";
  import CurveEditor from "./ui/CurveEditor.svelte";
  import Decide from "./ui/Decide.svelte";
  import Filmstrip from "./ui/Filmstrip.svelte";
  import FilterTile from "./ui/FilterTile.svelte";
  import Histogram from "./ui/Histogram.svelte";
  import HistoryStep from "./ui/HistoryStep.svelte";
  import IconButton from "./ui/IconButton.svelte";
  import PropChip from "./ui/PropChip.svelte";
  import RulerSlider from "./ui/RulerSlider.svelte";
  import Segmented from "./ui/Segmented.svelte";
  import Sheet from "./ui/Sheet.svelte";
  import SliderRow from "./ui/SliderRow.svelte";
  import Swatches from "./ui/Swatches.svelte";

  let { sel, frame, list, all, move, close }: { sel: string; frame: Frame; list: Frame[]; /** every frame of the selection, for its styles */ all: Frame[]; move: (f: Frame) => void; close: () => void } = $props();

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
  const first = (): Edit => ({ ...normalize($state.snapshot(frame.edit) as Edit | null), ...(frame.edit === null ? { crop: centred(FOUR_FIVE, 0) } : {}) });

  let draft = $state<Edit>(untrack(first));
  let committed: Edit = untrack(() => normalize($state.snapshot(frame.edit) as Edit | null));
  let ratio = $state<number | null>(untrack(() => (frame.edit === null ? FOUR_FIVE : null)));
  let touched = $state(false);

  type Tool = "light" | "curve" | "color" | "mixer" | "effects" | "calib" | "crop" | "filters" | "presets" | "history";
  let wide = $state(innerWidth >= 900);
  let tool = $state<Tool>("light");
  let prop = $state<Tone>("exposure");
  let hue = $state<Color>("red");
  let band = $state(1);
  let cal = $state<CalibKey>("rh");
  let before = $state(false);
  let clean = $state(false);
  let strip = $state(false);
  let menu = $state(false);
  let reviewing = $state(false);
  let toast = $state("");
  let icons = $state(localStorage.getItem("grain-icons") === "1");
  let hist = $state<H | null>(null);
  let error = $state("");
  let shown = $state({ w: 0, h: 0 });
  // the mixer starts folded since 2026-12-22 (photographer), also where the old list kept it open
  const PANELS = "grain-panels-2";
  let open = $state<Record<string, boolean>>({
    filter: true, light: true, curve: true, color: true, mixer: false, effects: true, calib: false,
    ...JSON.parse(localStorage.getItem(PANELS) || JSON.stringify({ ...JSON.parse(localStorage.getItem("grain-panels") || "{}"), mixer: false })),
  });
  let off = $state<Record<string, boolean>>({});
  let leftTab = $state<"presets" | "history">("presets");
  let allLooks = $state<LookInfo[]>([]);
  let steps = $state<Step[]>([]);
  let versions = $state<Version[]>([]);
  // this frame's states for undo and redo
  let undo = $state.raw<Edit[]>([]);
  let redo = $state.raw<Edit[]>([]);

  // another frame: its own edit, history and undo; the tool and the panels stay as they are
  let at = untrack(() => frame.id);
  function load() {
    draft = first();
    committed = normalize($state.snapshot(frame.edit) as Edit | null);
    ratio = frame.edit === null ? FOUR_FIVE : null;
    touched = false;
    before = false;
    undo = [];
    redo = [];
    off = {};
    steps = [];
    versions = [];
  }
  $effect.pre(() => {
    if (frame.id === at) return;
    at = frame.id;
    untrack(load);
  });
  // the steps and the versions, again when the agent's render has come
  $effect(() => {
    const id = frame.id;
    frame.rv;
    history(id).then((h) => {
      if (id !== frame.id) return;
      steps = h.steps;
      versions = h.versions;
    }).catch(() => {});
  });

  const k = $derived(list.findIndex((f) => f.id === frame.id));
  const rendered = $derived(frame.rv !== null && frame.edit_state === "applied");
  // nothing touched yet: the render from the RAF itself, not the page's drawing of it
  const real = $derived(rendered && !touched && !before && tool !== "crop" && !Object.values(off).some(Boolean));

  function say(t: string) {
    toast = t;
    setTimeout(() => (toast = ""), 1400);
  }
  function step(d: number) {
    const g = list[k + d];
    if (g) move(g);
    else say(d > 0 ? "Last frame" : "First frame");
  }
  function setDecision(c: { flag?: -1 | 0 | 1; stars?: number }) {
    if (c.flag !== undefined) frame.flag = c.flag;
    if (c.stars !== undefined) frame.stars = c.stars;
    decide(sel, frame.id, c);
    // what was picked is what was on the screen: a frame without an edit takes its 4:5 crop along
    if (c.flag === 1 && frame.edit === null) commit("Crop 4:5");
    // a reject goes on to the next frame, a pick stays: the stars come after it
    if (c.flag === -1) step(1);
  }

  // the neighbours' pictures load ahead, both what is shown first and what is drawn on
  $effect(() => {
    for (const d of [1, -1, 2]) {
      const g = list[k + d];
      if (!g) continue;
      new Image().src = `/img/${g.id}-m.jpg?v=${g.v}`;
      if (g.rv && g.edit_state === "applied") new Image().src = `/img/${g.id}-r-${g.rv}.jpg`;
    }
  });

  onMount(() => {
    looks().then((l) => (allLooks = l));
    document.body.style.overflow = "hidden";
    const resize = () => (wide = innerWidth >= 900);
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLInputElement | null;
      const range = t?.tagName === "INPUT" && t.type === "range";
      if (reviewing || menu || (t?.tagName === "INPUT" && !range) || t?.tagName === "TEXTAREA") return;
      const c = e.key.toLowerCase();
      if (e.ctrlKey || e.metaKey) {
        if (c === "z") (e.preventDefault(), e.shiftKey ? doRedo() : doUndo());
        return;
      }
      if (e.altKey) return;
      if (c === "escape") clean ? (clean = false) : close();
      else if (c === "\\") before = true;
      else if (c === "arrowright" && !range) step(1);
      else if (c === "arrowleft" && !range) step(-1);
      else if (c === " ") (e.preventDefault(), step(1));
      else if (c === "f") clean = !clean;
      else if (c === "r") tool = tool === "crop" ? "light" : "crop";
      else if (c === "p") setDecision({ flag: 1 });
      else if (c === "x") setDecision({ flag: -1 });
      else if (c === "u") setDecision({ flag: 0 });
      else if (/^[0-5]$/.test(c)) setDecision({ stars: Number(c) });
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
    if (off.mixer) delete e.mixer;
    if (off.curve) delete e.curve;
    if (off.calib) delete e.calib;
    if (off.filter) e.look = null;
    return e;
  });

  function record(e: Edit, label: string) {
    frame.edit = e;
    frame.edited = new Date().toISOString();
    frame.edit_state = "pending";
    touched = true;
    saveEdit(frame.id, e, label);
    steps = [{ n: (steps[0]?.n ?? 0) + 1, label, at: new Date().toISOString(), edit: e }, ...steps];
  }

  /** A finished gesture: one step of the history, sent at once. */
  function commit(label?: string) {
    const e = normalize($state.snapshot(draft) as Edit);
    if (JSON.stringify(e) === JSON.stringify(committed)) return;
    const text = label ?? describe(committed, e);
    undo = [...undo, committed];
    redo = [];
    committed = e;
    record(e, text);
  }
  function restore(e: Edit, label: string) {
    draft = normalize(structuredClone($state.snapshot(e) as Edit));
    commit(label);
  }
  function jump(e: Edit, label: string) {
    draft = structuredClone(e);
    committed = structuredClone(e);
    record(structuredClone(e), label);
  }
  function doUndo() {
    const e = undo.at(-1);
    if (!e) return;
    undo = undo.slice(0, -1);
    redo = [...redo, committed];
    jump(e, "Undo");
  }
  function doRedo() {
    const e = redo.at(-1);
    if (!e) return;
    redo = redo.slice(0, -1);
    undo = [...undo, committed];
    jump(e, "Redo");
  }

  const set = (key: Tone, v: number) => {
    touched = true;
    if (isZone(key) && draft.scale !== 2) {
      // the first touch moves an old edit to the wide scale: there a value does twice as much
      for (const z of ZONE_KEYS) if (z !== key) draft[z] = Math.round(draft[z] / 2);
      draft.scale = 2;
    }
    (draft as any)[key] = v;
  };
  const setMix = (c: Color, i: number, v: number) => {
    touched = true;
    const x = [...(draft.mixer?.[c] ?? [0, 0, 0])] as [number, number, number];
    x[i] = v;
    draft.mixer = { ...draft.mixer, [c]: x };
  };
  const setCal = (key: CalibKey, v: number) => ((touched = true), (draft.calib = { ...draft.calib, [key]: v }));
  const setCurve = (c: Curves) => ((touched = true), (draft.curve = c));
  const signed = (v: number) => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(Math.round(v));
  const BANDS = [["Hue", "hue"], ["Saturation", "saturation"], ["Luminance", "luminance"]] as const;
  const bandTrack = (c: Color, i: number) => {
    const s = COLOR_NAMES[c][1], ring = Object.values(COLOR_NAMES).map((x) => x[1]), n = ring.indexOf(s);
    return i === 0 ? `linear-gradient(90deg,${ring[(n + 7) % 8]},${s},${ring[(n + 1) % 8]})` : i === 1 ? `linear-gradient(90deg,#8a8a8a,${s})` : `linear-gradient(90deg,#1a1a1a,${s},#f0f0f0)`;
  };

  const cur = $derived(CONTROLS.find((c) => c.key === prop)!);
  const control = (key: Tone) => CONTROLS.find((c) => c.key === key)!;
  const showOf = (c: Control) => (v: number) => show(c.key, v, frame.start?.temp);

  function resetAll() {
    draft = { ...NO_EDIT, crop: centred(FOUR_FIVE, 0) };
    ratio = FOUR_FIVE;
    commit("Reset");
  }
  function resetSection(s: string) {
    for (const c of CONTROLS) if (c.section === s) (draft as any)[c.key] = 0;
    if (s === "mixer" || s === "curve" || s === "calib") delete draft[s];
    commit(`Reset ${PANEL[s]}`);
  }

  function pickLook(l: LookInfo | null) {
    draft.look = l ? { key: l.key, amount: draft.look?.key === l.key ? draft.look.amount : 100 } : null;
    commit(l ? `Filter ${l.name}` : "Filter off");
  }
  function applyPreset(p: Preset) {
    draft = withPreset(draft, p, frame.start?.temp);
    commit(`Preset ${p.name}`);
  }
  function wearStyle(e: Edit, from: number) {
    draft = withSettings(draft, $state.snapshot(e) as Edit);
    commit(`Style of #${from}`);
  }
  function copySettings() {
    clipboard.edit = settingsOf($state.snapshot(draft) as Edit);
    clipboard.from = frame.id;
    say("Settings copied");
  }
  function pasteSettings() {
    if (!clipboard.edit) return;
    draft = withSettings(draft, $state.snapshot(clipboard.edit) as Edit);
    commit(`Paste settings from #${clipboard.from}`);
  }

  // The tiles show this very frame through each filter, preset and style. Only the group in
  // sight is drawn, again when the frame or what lies under the tile has changed.
  let group = $state(localStorage.getItem("grain-films") ?? "Fujifilm");
  const SHELVES = [...new Set(PRESETS.map((p) => p.group))];
  let shelf = $state(SHELVES.find((g) => g === localStorage.getItem("grain-presets")) ?? SHELVES[0]);
  let thumbs = $state<Record<string, string>>({});
  let drawn = new Map<string, string>();
  const plain = () => `/img/${frame.id}-s.jpg?v=${frame.v}`;
  function tiles(shown: boolean, items: { key: string; edit: Edit }[]) {
    const f = frame, id = frame.id;
    const todo = shown ? items.filter((x) => drawn.get(x.key) !== id + JSON.stringify(x.edit)) : [];
    if (!todo.length) return;
    let alive = true;
    const t = setTimeout(() => {
      drawTiles($state.snapshot(f) as Frame, todo, (key, src) => {
        thumbs[key] = src;
        drawn.set(key, id + JSON.stringify(todo.find((x) => x.key === key)!.edit));
      }, () => alive).catch(() => {});
    }, 250);
    return () => ((alive = false), clearTimeout(t));
  }
  // a slider under the finger does not redraw the tiles: they follow the finished gesture
  let settled = $state.raw<Edit>(untrack(() => normalize($state.snapshot(draft) as Edit)));
  $effect(() => {
    const e = normalize($state.snapshot(draft) as Edit);
    const t = setTimeout(() => (settled = e), 450);
    return () => clearTimeout(t);
  });
  $effect(() => {
    const at = { ...settled, look: null };
    return tiles(wide ? !!open.filter && !clean : tool === "filters", [{ key: "f:", edit: at }, ...allLooks.filter((l) => l.group === group && l.file).map((l) => ({ key: `f:${l.key}`, edit: { ...at, look: { key: l.key, amount: 100 } } }))]);
  });
  const presetsShown = $derived(wide ? leftTab === "presets" && !clean : tool === "presets");
  const worn = $derived(styles(all));
  const wears = $derived(JSON.stringify(settingsOf($state.snapshot(draft) as Edit)));
  $effect(() => tiles(presetsShown, (everyStyle ? worn : worn.slice(0, FEW)).map((s) => ({ key: `s:${s.key}`, edit: withSettings(settled, s.edit) }))));
  $effect(() => tiles(presetsShown, PRESETS.filter((p) => p.group === shelf).map((p) => ({ key: `p:${p.name}`, edit: withPreset(settled, p, frame.start?.temp) }))));
  // the last nine used stand in sight, the rest behind a button
  const FEW = 9;
  let everyStyle = $state(false);
  const styleName = (e: Edit) => (e.look ? `${allLooks.find((l) => l.key === e.look!.key)?.name ?? lookName(e.look.key)}${e.look.amount === 100 ? "" : ` ${e.look.amount}`}` : "No filter");
  const styleRest = (e: Edit) => describe(NO_EDIT, { ...e, look: null }).replace("No change", "");

  const lookInfo = $derived(allLooks.find((l) => l.key === draft.look?.key));
  const groups = $derived([...new Set(allLooks.map((l) => l.group))]);

  const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  /** "v2 · rendered 14:05" over the step a version was rendered from */
  function markOf(s: Step): string {
    const v = versions.find((x) => JSON.stringify(x.edit) === JSON.stringify(s.edit));
    return v ? `v${versions.length - versions.indexOf(v)} · rendered ${time(v.at)}` : "";
  }
  const PANEL: Record<string, string> = { filter: "Filter", light: "Light", curve: "Curve", color: "Color", mixer: "Color Mixer", effects: "Effects", calib: "Calibration" };
  const changedIn = (s: string) =>
    s === "filter" ? draft.look !== null : s === "mixer" ? !!normalize(draft).mixer : s === "curve" ? !!normalize(draft).curve : s === "calib" ? !!normalize(draft).calib : CONTROLS.some((c) => c.section === s && draft[c.key] !== 0);
  const PHONE_TOOLS: { key: Tool; label: string }[] = [
    { key: "presets", label: "Presets" },
    { key: "light", label: "Light" }, { key: "curve", label: "Curve" }, { key: "color", label: "Color" }, { key: "effects", label: "Effects" },
    { key: "filters", label: "Filters" }, { key: "crop", label: "Crop" }, { key: "mixer", label: "Mixer" }, { key: "calib", label: "Calibration" }, { key: "history", label: "History" },
  ];
  $effect(() => {
    // the chips of a section start at its first control
    if (tool === "light" || tool === "color" || tool === "effects") {
      const t = tool;
      untrack(() => {
        if (control(prop).section !== t) prop = CONTROLS.find((c) => c.section === t)!.key;
      });
    }
  });
  function fold(s: string) {
    open[s] = !open[s];
    localStorage.setItem(PANELS, JSON.stringify(open));
  }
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

  // the hand on the picture: sideways to the next frame, down to the grid, a tap hides
  // everything but the frame, a held finger shows it before the edit
  let t0: { x: number; y: number } | null = null;
  let hold: ReturnType<typeof setTimeout> | undefined;
  function down(e: PointerEvent) {
    if (tool === "crop" || (e.pointerType === "mouse" && wide)) return;
    t0 = { x: e.clientX, y: e.clientY };
    hold = setTimeout(() => (before = true), 350);
  }
  function drift(e: PointerEvent) {
    if (t0 && !before && Math.hypot(e.clientX - t0.x, e.clientY - t0.y) > 10) clearTimeout(hold);
  }
  function lift(e: PointerEvent) {
    clearTimeout(hold);
    if (!t0) return;
    const dx = e.clientX - t0.x, dy = e.clientY - t0.y;
    t0 = null;
    if (before) return void (before = false);
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) step(dx < 0 ? 1 : -1);
    else if (dy > 90) close();
    else if (Math.hypot(dx, dy) < 10) clean = !clean;
  }
  const day = $derived(new Date(frame.captured.slice(0, 10)).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }));
  const status = $derived(before ? "Before the edit" : real ? "Render from the RAF" : frame.edit_state === "pending" ? "Preview · the agent has not rendered it yet" : "Preview");
</script>

{#snippet glyph(name: string)}<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={ICONS[name]} /></svg>{/snippet}

{#snippet picture()}
  <div class="pic">
    <Stage {frame} edit={view} crop={tool !== "crop"} {before} bind:shown onhistogram={(h) => (hist = h)} onerror={(m) => (error = m)} />
    {#if real}<img class="real" src="/img/{frame.id}-r-{frame.rv}.jpg" alt="" draggable="false" />{/if}
    {#if tool === "crop" && !before && shown.w}
      <Cropper bind:crop={draft.crop} {ratio} w={shown.w} h={shown.h} onend={() => commit()} />
    {/if}
    {#if error}<div class="err">{error}</div>{/if}
    {#if !clean}<div class="note">{lookInfo && !lookInfo.file && !real ? `${lookInfo.name}: only the render from the RAF shows this filter` : status}</div>{/if}
    {#if toast}<div class="toast">{toast}</div>{/if}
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
    {#each groups as g}<button class={["grp", group === g && "on"]} onclick={() => ((group = g), localStorage.setItem("grain-films", g))}>{g}</button>{/each}
  </div>
  <div class="tiles">
    <FilterTile name="None" src={thumbs["f:"] ?? plain()} on={!draft.look} onclick={() => pickLook(null)} />
    {#each allLooks.filter((l) => l.group === group) as l (l.key)}
      <FilterTile name={l.name} title={l.note} src={l.file ? (thumbs[`f:${l.key}`] ?? plain()) : null} on={draft.look?.key === l.key} onclick={() => pickLook(l)} />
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
  <div class="caps pg first">This selection {#if worn.length > FEW}<button class="link" onclick={() => (everyStyle = !everyStyle)}>{everyStyle ? "Fewer" : `All ${worn.length}`}</button>{/if}</div>
  {#if worn.length}
    <div class="tiles">
      {#each everyStyle ? worn : worn.slice(0, FEW) as s (s.key)}
        <FilterTile name={styleName(s.edit)} sub={styleRest(s.edit)} count={s.ids.length} title="{describe(NO_EDIT, s.edit)} · from #{s.ids[0]}" src={thumbs[`s:${s.key}`] ?? plain()}
          on={wears === s.key} onclick={() => wearStyle(s.edit, s.ids[0])} />
      {/each}
    </div>
  {:else}
    <div class="muted small">Edit a frame and its settings appear here, ready for the next one.</div>
  {/if}
  <div class="caps pg">Library</div>
  <div class="groups">
    {#each SHELVES as g}<button class={["grp", shelf === g && "on"]} onclick={() => ((shelf = g), localStorage.setItem("grain-presets", g))}>{g}</button>{/each}
  </div>
  <div class="tiles">
    {#each PRESETS.filter((p) => p.group === shelf) as p (p.name)}
      <FilterTile name={p.name} title={p.note ? `${p.name}: ${p.note}` : p.name} src={thumbs[`p:${p.name}`] ?? plain()} onclick={() => applyPreset(p)} />
    {/each}
  </div>
  <div class="caps pg">From another selection</div>
  <div class="clip">
    <Button small onclick={copySettings}>Copy settings</Button>
    <Button small kind={clipboard.edit && clipboard.from !== frame.id ? "primary" : "secondary"} disabled={!clipboard.edit || clipboard.from === frame.id} onclick={pasteSettings}>
      Paste{clipboard.from ? ` from #${clipboard.from}` : ""}
    </Button>
  </div>
{/snippet}

{#snippet historyList()}
  {#if versions.length}<div class="caps pg">Versions <button class="link" onclick={() => (reviewing = true)}>Compare</button></div>{/if}
  {#each versions as v, i (v.rv)}
    <button class="preset" onclick={() => restore(v.edit, `Back to v${versions.length - i}`)}><b>v{versions.length - i}</b><span class="muted">rendered {time(v.at)}</span></button>
  {/each}
  <div class="caps pg">History</div>
  {#each steps as s, i (s.n)}
    <HistoryStep label={s.label} at={time(s.at)} current={i === 0} mark={markOf(s)} onclick={() => restore(s.edit, `Back to: ${s.label}`)} />
  {/each}
  {#if !steps.length}<div class="muted small">No steps yet.</div>{/if}
{/snippet}

{#snippet head(s: string)}
  <div class="head">
    <button class="fold" onclick={() => fold(s)} aria-expanded={!!open[s]}><i>{open[s] ? "▾" : "▸"}</i> {PANEL[s]}</button>
    {#if changedIn(s)}
      {#if s !== "filter"}<button class="rs" onclick={() => resetSection(s)}>Reset</button>{/if}
      <button class={["eye", off[s] && "shut"]} title="Show the frame without this section" aria-label="{PANEL[s]} on or off" onclick={() => (off[s] = !off[s])}>{off[s] ? "◌" : "◉"}</button>
    {/if}
  </div>
{/snippet}

{#snippet sliders(section: string)}
  {#each CONTROLS.filter((c) => c.section === section) as c (c.key)}
    <SliderRow label={c.label} value={draft[c.key]} min={c.min} max={c.max} step={c.step} track={c.track} show={showOf(c)}
      input={(v) => set(c.key, v)} commit={(v) => (set(c.key, v), commit())} />
  {/each}
{/snippet}

<div class={["ed", wide ? "wide" : "phone", clean && "clean"]} in:fade={{ duration: motion(180) }}>
  {#if wide}
    {#if !clean}
      <aside class="left">
        <Segmented options={[{ key: "presets", label: "Presets" }, { key: "history", label: "History" }]} bind:value={leftTab} />
        <div class="scroll">
          {#if leftTab === "presets"}{@render presetList()}{:else}{@render historyList()}{/if}
        </div>
      </aside>
    {/if}
    <main class="center">
      {#if !clean}
        <div class="bar">
          <div class="acts">
            <Button kind="ghost" small onclick={close}>‹ Grid</Button>
            <span class="muted small">{k + 1} / {list.length} · {frame.file} · #{frame.id}</span>
          </div>
          <div class="acts">
            <IconButton label="Undo (Ctrl+Z)" onclick={doUndo} dim={!undo.length}>{@render glyph("undo")}</IconButton>
            <IconButton label="Redo (Ctrl+Shift+Z)" onclick={doRedo} dim={!redo.length}>{@render glyph("redo")}</IconButton>
            <IconButton label="Crop (R)" on={tool === "crop"} onclick={() => (tool = tool === "crop" ? "light" : "crop")}>{@render glyph("crop")}</IconButton>
            <button class="hold" onpointerdown={() => (before = true)} onpointerup={() => (before = false)} onpointerleave={() => (before = false)}>Before \</button>
            <button class="hold" disabled={!versions.length} onclick={() => (reviewing = true)}>Versions</button>
            <button class="hold" onclick={() => (clean = true)} title="Only the frame">Full F</button>
          </div>
        </div>
      {/if}
      <div class="frame" role="presentation">{@render picture()}</div>
      {#if !clean}
        {#if tool === "crop"}<div class="under">{@render cropTools()}</div>{/if}
        <div class="verdict">
          <div class="why"><b>{frame.place || "Place not set"} · {day}</b>{#if frame.note}<span title={frame.note}>{frame.note}</span>{/if}</div>
          <Decide flag={frame.flag} stars={frame.stars} set={setDecision} />
          <div class="keys">P pick · X reject · 0–5 stars · ← →</div>
        </div>
        <Filmstrip {list} current={frame} go={move} h={84} />
      {/if}
    </main>
    {#if !clean}
      <aside class="right">
        <Histogram data={hist} info={frame.shot ?? ""} />
        <div class="scroll">
          <div class="sect">{@render head("filter")}{#if open.filter}{@render filterTiles()}{/if}</div>
          <div class="sect">{@render head("light")}{#if open.light}{@render sliders("light")}{/if}</div>
          <div class="sect">{@render head("curve")}{#if open.curve}<CurveEditor curve={draft.curve} {hist} height={220} input={setCurve} commit={() => commit()} />{/if}</div>
          <div class="sect">{@render head("color")}{#if open.color}{@render sliders("color")}{/if}</div>
          <div class="sect">{@render head("effects")}{#if open.effects}{@render sliders("effects")}{/if}</div>
          <div class="sect">{@render head("mixer")}{#if open.mixer}
            <Swatches mixer={draft.mixer} bind:value={hue} />
            {#each BANDS as [name], i (name)}
              <SliderRow label={name} value={draft.mixer?.[hue]?.[i] ?? 0} min={-100} max={100} step={1} track={bandTrack(hue, i)} show={signed} input={(v) => setMix(hue, i, v)} commit={(v) => (setMix(hue, i, v), commit())} />
            {/each}
          {/if}</div>
          <div class="sect">{@render head("calib")}{#if open.calib}
            {#each CALIB as c, i (c)}
              {#if CALIB_NAMES[c][0] !== CALIB_NAMES[CALIB[i - 1]]?.[0]}<div class="caps pg">{CALIB_NAMES[c][0]}</div>{/if}
              <SliderRow label={CALIB_NAMES[c][1]} value={draft.calib?.[c] ?? 0} min={-100} max={100} step={1} track={CALIB_NAMES[c][2]} show={signed} input={(v) => setCal(c, v)} commit={(v) => (setCal(c, v), commit())} />
            {/each}
          {/if}</div>
          <div class="foot"><Button kind="ghost" small onclick={resetAll}>Reset all</Button></div>
        </div>
      </aside>
    {/if}
  {:else}
    {#if !clean}
      <div class="ptop">
        <button class="ic" onclick={close} aria-label="Back to the grid">{@render glyph("back")}</button>
        <button class={["count", strip && "on"]} onclick={() => (strip = !strip)} aria-expanded={strip} aria-label="Frames of the selection">{@render glyph("film")}{k + 1} / {list.length}</button>
        <div class="acts">
          <button class="ic" disabled={!undo.length} onclick={doUndo} aria-label="Undo">{@render glyph("undo")}</button>
          <button class="ic" disabled={!redo.length} onclick={doRedo} aria-label="Redo">{@render glyph("redo")}</button>
          <button class="ic" onpointerdown={() => (before = true)} onpointerup={() => (before = false)} onpointercancel={() => (before = false)} onpointerleave={() => (before = false)} aria-label="Hold to see before the edit">{@render glyph("before")}</button>
          <button class="ic" onclick={() => (menu = true)} aria-label="More">{@render glyph("more")}</button>
        </div>
      </div>
      {#if strip}<div in:fly={{ y: -20, duration: motion(160) }}><Filmstrip {list} current={frame} go={(f) => ((strip = false), move(f))} h={76} /></div>{/if}
    {/if}
    <div class="frame" onpointerdown={down} onpointermove={drift} onpointerup={lift} onpointercancel={() => (clearTimeout(hold), (before = false), (t0 = null))} role="presentation">{@render picture()}</div>
    {#if !clean}
      <div class="pdec"><Decide flag={frame.flag} stars={frame.stars} set={setDecision} /></div>
      <div class="tools" in:fly={{ y: 80, duration: motion(240), easing: cubicOut }}>
        {#if tool === "light" || tool === "color" || tool === "effects"}
          <div class="chips">
            {#each CONTROLS.filter((x) => x.section === tool) as x (x.key)}
              <PropChip label={x.label} icon={icons ? x.key : ""} changed={draft[x.key] !== 0} on={prop === x.key} onclick={() => (prop = x.key)} />
            {/each}
          </div>
          <RulerSlider label={cur.label} value={draft[cur.key]} min={cur.min} max={cur.max} step={cur.step} show={showOf(cur)} input={(v) => set(cur.key, v)} commit={(v) => (set(cur.key, v), commit())} />
        {:else if tool === "curve"}
          <CurveEditor curve={draft.curve} {hist} height={180} input={setCurve} commit={() => commit()} />
        {:else if tool === "mixer"}
          <Swatches mixer={draft.mixer} bind:value={hue} />
          <div class="chips three">
            {#each BANDS as [name, icon], i (name)}<PropChip label={name} icon={icons ? icon : ""} changed={!!draft.mixer?.[hue]?.[i]} on={band === i} onclick={() => (band = i)} />{/each}
          </div>
          <RulerSlider label="{COLOR_NAMES[hue][0]} {BANDS[band][0].toLowerCase()}" value={draft.mixer?.[hue]?.[band] ?? 0} min={-100} max={100} step={1} show={signed} input={(v) => setMix(hue, band, v)} commit={(v) => (setMix(hue, band, v), commit())} />
        {:else if tool === "calib"}
          <div class="chips">
            {#each CALIB as c (c)}<PropChip label="{CALIB_NAMES[c][0].replace(' Primary', '')} {CALIB_NAMES[c][1].toLowerCase()}" changed={!!draft.calib?.[c]} on={cal === c} onclick={() => (cal = c)} />{/each}
          </div>
          <RulerSlider label="{CALIB_NAMES[cal][0]} {CALIB_NAMES[cal][1].toLowerCase()}" value={draft.calib?.[cal] ?? 0} min={-100} max={100} step={1} show={signed} input={(v) => setCal(cal, v)} commit={(v) => (setCal(cal, v), commit())} />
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
          <button class={[tool === t.key && "on"]} onclick={(e) => ((tool = t.key), e.currentTarget.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" }))}>{t.label}{#if changedIn(t.key === "filters" ? "filter" : t.key)}<i></i>{/if}</button>
        {/each}
      </nav>
    {/if}
  {/if}
</div>

<Sheet open={menu} close={() => (menu = false)} title="{frame.file} · #{frame.id}">
  <p class="info">{frame.place || "Place not set"} · {day}{#if frame.shot}<br />{frame.shot}{/if}{#if frame.note}<br />{frame.note}{/if}</p>
  <button class="mi" onclick={() => ((menu = false), copySettings())}>Copy settings</button>
  <button class="mi" disabled={!clipboard.edit || clipboard.from === frame.id} onclick={() => ((menu = false), pasteSettings())}>Paste settings{clipboard.from ? ` from #${clipboard.from}` : ""}</button>
  <button class="mi" disabled={!versions.length} onclick={() => ((menu = false), (reviewing = true))}>Compare versions</button>
  <button class="mi" onclick={() => ((icons = !icons), localStorage.setItem("grain-icons", icons ? "1" : "0"))}>Tools as icons <b>{icons ? "On" : "Off"}</b></button>
  <button class="mi" onclick={() => ((menu = false), resetAll())}>Reset all</button>
</Sheet>

{#if reviewing}<Review {frame} close={() => ((reviewing = false), load(), history(frame.id).then((h) => ((steps = h.steps), (versions = h.versions))).catch(() => {}))} />{/if}

<style>
  .ed { position: fixed; inset: 0; background: #0b0b0b; z-index: 30; }
  .pic { position: absolute; inset: 0; }
  .real { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; background: #0b0b0b; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
  .toast { position: absolute; left: 50%; top: 45%; transform: translate(-50%, -50%); background: rgba(30, 30, 30, .92); padding: 8px 16px; border-radius: 18px; font-size: 14px; }
  .link { background: none; border: 0; color: var(--acc); font-size: 12px; text-transform: none; letter-spacing: 0; float: right; }
  .err, .note { position: absolute; left: 50%; bottom: 8px; transform: translateX(-50%); background: rgba(0, 0, 0, .7); padding: 4px 10px; border-radius: 10px; font-size: 12px; white-space: nowrap; pointer-events: none; color: #d4d4d4; }
  .err { color: var(--rej); top: 8px; bottom: auto; }
  .small { font-size: 12px; }
  .hold { background: none; border: 1px solid var(--line); border-radius: 14px; padding: 4px 12px; font-size: 13px; color: var(--dim); user-select: none; touch-action: none; }
  .hold:disabled { opacity: .4; }
  .hold:active { color: var(--fg); border-color: var(--fg); }

  /* desktop */
  .wide { display: grid; grid-template-columns: 260px minmax(0, 1fr) 320px; }
  .wide.clean { grid-template-columns: 1fr; }
  @media (min-width: 1900px) { .wide:not(.clean) { grid-template-columns: 300px minmax(0, 1fr) 380px; } }
  @media (max-width: 1180px) { .wide:not(.clean) { grid-template-columns: minmax(0, 1fr) 300px; } .left { display: none !important; } }
  .left, .right { background: var(--panel); display: flex; flex-direction: column; min-height: 0; padding: 10px; gap: 10px; }
  .left { border-right: 1px solid var(--hair); }
  .right { border-left: 1px solid var(--hair); }
  .scroll { overflow: auto; flex: 1; min-height: 0; }
  .center { display: flex; flex-direction: column; min-width: 0; }
  .bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 10px; }
  .acts { display: flex; align-items: center; gap: 4px; }
  .wide .frame { position: relative; flex: 1; margin: 4px 16px 10px; min-height: 0; }
  .clean .frame { margin: 0 !important; background: #000; }
  .verdict { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 16px; padding: 0 16px 6px; }
  .why { min-width: 0; font-size: 12px; color: var(--dim); display: flex; flex-direction: column; }
  .why b { font-weight: 500; color: var(--fg); }
  .why span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .keys { text-align: right; font-size: 12px; color: var(--faint); }
  .under { padding: 0 16px 14px; max-width: 640px; margin: 0 auto; width: 100%; }
  .sect { border-top: 1px solid var(--hair); padding: 8px 0; }
  .head { display: flex; align-items: center; gap: 6px; margin-bottom: 4px; }
  .fold { background: none; border: 0; padding: 0; font-weight: 600; font-size: 13px; flex: 1; text-align: left; }
  .eye { background: none; border: 0; color: var(--dim); font-size: 13px; }
  .eye.shut { color: var(--acc); }
  .rs { background: none; border: 0; color: var(--dim); font-size: 12px; }
  .fold i { font-style: normal; color: var(--dim); }
  .foot { padding: 8px 0; text-align: right; }

  /* phone */
  .phone { display: flex; flex-direction: column; }
  .ptop { display: flex; align-items: center; justify-content: space-between; padding: calc(env(safe-area-inset-top) + 2px) 4px 0; }
  .ptop .acts { gap: 0; }
  .ic { width: 44px; height: 44px; border: 0; padding: 0; background: none; display: inline-flex; align-items: center; justify-content: center; touch-action: manipulation; user-select: none; }
  .ic:disabled { opacity: .3; }
  .count { height: 36px; padding: 0 12px; border-radius: 18px; border: 1px solid var(--line); background: none; font-size: 13px; color: var(--dim); display: inline-flex; align-items: center; gap: 7px; font-variant-numeric: tabular-nums; }
  .count.on { color: var(--acc); border-color: var(--acc); }
  .phone .frame { position: relative; flex: 1; min-height: 0; margin: 4px 0; touch-action: none; user-select: none; }
  .pdec { padding: 4px 14px 2px; }
  .tools { padding: 8px 14px 6px; max-height: 44vh; overflow: auto; }
  .chips { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; padding-bottom: 8px; margin: 0 -14px; padding-left: 14px; padding-right: 14px; }
  .chips::-webkit-scrollbar { display: none; }
  .chips.three { justify-content: center; padding-top: 4px; }
  .ptabs { display: flex; overflow-x: auto; scrollbar-width: none; border-top: 1px solid var(--hair); padding: 0 6px calc(env(safe-area-inset-bottom) + 8px); }
  .ptabs::-webkit-scrollbar { display: none; }
  .ptabs button { position: relative; flex: none; background: none; border: 0; height: 48px; padding: 0 14px; font-size: 14px; font-weight: 500; color: var(--dim); }
  .ptabs button.on { color: var(--fg); box-shadow: inset 0 2px 0 var(--acc); }
  .ptabs i { position: absolute; right: 6px; top: 13px; width: 5px; height: 5px; border-radius: 50%; background: var(--acc); }
  .list { padding-bottom: 8px; }
  .info { font-size: 13px; color: var(--dim); margin: 0 0 8px; line-height: 1.5; }
  .mi { display: flex; justify-content: space-between; align-items: center; width: 100%; height: 48px; border: 0; border-top: 1px solid var(--hair); background: none; text-align: left; font-size: 15px; padding: 0 2px; }
  .mi b { font-weight: 500; color: var(--acc); }
  .mi:disabled { opacity: .4; }

  /* shared tools */
  .crop-tools { display: flex; flex-direction: column; gap: 8px; }
  .ratios { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; }
  .ratios::-webkit-scrollbar { display: none; }
  .ratio { height: 38px; flex: none; background: none; border: 1px solid var(--line); border-radius: 8px; padding: 6px 10px; font-size: 13px; }
  .ratio.on { border-color: var(--acc); color: var(--acc); }
  .turns { display: flex; align-items: center; gap: 6px; }
  .level { flex: 1; min-width: 0; }
  .groups { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; margin-bottom: 8px; }
  .groups::-webkit-scrollbar { display: none; }
  .grp { flex: none; background: none; border: 0; padding: 8px 10px; font-size: 12px; color: var(--dim); border-radius: 12px; }
  .grp.on { background: var(--raised); color: var(--fg); }
  .tiles { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; padding: 2px 2px 6px; }
  .tiles::-webkit-scrollbar { display: none; }
  .wide .tiles { --tile: 100%; display: grid; grid-template-columns: repeat(auto-fill, minmax(68px, 1fr)); align-content: start; overflow: visible; }
  /* a long group of films scrolls in its own window, the sliders stay near */
  .right .tiles { max-height: 262px; overflow-y: auto; scrollbar-width: thin; }
  .amount { display: grid; grid-template-columns: auto 1fr 36px; gap: 8px; align-items: center; font-size: 12px; margin-top: 6px; }
  .amount input { accent-color: var(--acc); }
  .clip { display: flex; gap: 6px; margin-bottom: 8px; }
  .pg { margin: 14px 0 6px; }
  .first { margin-top: 2px; }
  .wide .groups { flex-wrap: wrap; gap: 2px; }
  .preset { display: flex; flex-direction: column; align-items: flex-start; width: 100%; background: none; border: 0; padding: 6px 8px; border-radius: 6px; text-align: left; }
  .preset:hover { background: var(--raised); }
  .preset b { font-weight: 500; font-size: 13px; }
  .preset span { font-size: 11px; }
</style>
