<script lang="ts">
  // Calendar: a month with every post of the plan on its day, the posts of the chosen day
  // under it and, when a post is being dated, the time it goes out. A dot is a post, its
  // colour the state; a ring is a day the plan only proposes, nobody chose it yet. Where there
  // is room several months stand one under another.
  import { addMonth, dayName, monthDays, monthName, nextSlot, type DayItem } from "../lib/posts.svelte";
  let { date, time = "", items, today, now = "", locked = false, months = 1, pick, setTime, open }: {
    date: string; time?: string; items: DayItem[]; today: string; now?: string; locked?: boolean; months?: number;
    pick: (date: string, time?: string) => void; setTime?: (time: string) => void; open?: (i: DayItem) => void;
  } = $props();

  let month = $state<string | null>(null);
  // several months begin with the one it is now, so what already stands before the day is seen too
  const shownMonth = $derived.by(() => {
    if (month) return month;
    const own = date.slice(0, 7), from = today.slice(0, 7);
    return Array.from({ length: months }, (_, i) => addMonth(from, i)).includes(own) ? from : own;
  });
  const run = $derived(Array.from({ length: months }, (_, i) => addMonth(shownMonth, i)));
  const byDay = $derived.by(() => {
    const m = new Map<string, DayItem[]>();
    for (const i of items) m.set(i.date, [...(m.get(i.date) ?? []), i]);
    return m;
  });
  const there = $derived(byDay.get(date) ?? []);
  const QUICK = [["Morning", "09:00"], ["Midday", "13:00"], ["Usual", "16:20"], ["Evening", "19:00"]] as const;
  const two = (n: number) => String(n).padStart(2, "0");
  const over = (t: string) => date === today && t <= now;
  // dating a post: a day that is over cannot be chosen, today only while a slot is left
  const dead = (d: string) => !!setTime && (locked || d < today || (d === today && !nextSlot(now)));
  function choose(d: string) {
    if (!run.includes(d.slice(0, 7))) month = d.slice(0, 7);
    else month = shownMonth;
    pick(d, setTime && d === today && time <= now ? (nextSlot(now) ?? undefined) : undefined);
  }
</script>

<div class={["cal", months > 1 && setTime && "timed"]}>
  {#each run as mo, k (mo)}
  <div class={["top", k && "more"]}>
    {#if !k}<button onclick={() => (month = addMonth(shownMonth, -1))} aria-label="Month before">‹</button>{/if}
    <b>{monthName(mo)}</b>
    {#if !k}<button onclick={() => (month = addMonth(shownMonth, 1))} aria-label="Next month">›</button>{/if}
  </div>
  <div class="grid">
    {#each ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"] as w (w)}<span class="wd">{w}</span>{/each}
    {#each monthDays(mo) as d (d)}
      {const on = $derived(byDay.get(d) ?? [])}
      <button class={["d", d === date && "on", d === today && "today", d.slice(0, 7) !== mo && (months > 1 ? "gone" : "out")]} disabled={dead(d)} onclick={() => choose(d)}
        aria-label="{dayName(d)}{on.length ? `, ${on.length} ${on.length === 1 ? 'post' : 'posts'}` : ''}" aria-pressed={d === date}>
        {Number(d.slice(8))}
        <span class="dots">{#each on.slice(0, 4) as i (i.key)}<i class={[i.state, i.planned && "planned", i.here && "here"]}></i>{/each}</span>
      </button>
    {/each}
  </div>
  {/each}
  <div class="key"><span><i class="published"></i>published</span><span><i class="queued"></i>queued</span><span><i class="approved"></i>approved</span><span><i class="draft"></i>draft</span><span><i class="draft planned"></i>proposed</span></div>

  <div class="list">
    <div class="h">{dayName(date)}{there.length ? "" : " · no posts"}</div>
    {#each there as i (i.key)}
      <button class={["it", i.here && "me"]} disabled={!open || i.here} onclick={() => open?.(i)}>
        <img src={i.src} alt="" /><b>{i.out || "–"}</b><span>{i.label}</span><small>{i.here ? "this post" : i.planned ? "proposed" : i.state}</small>
      </button>
    {/each}
  </div>

  {#if setTime}
    <div class="time">
      <span class="h">Bangkok time</span>
      <span class="sel">
        <select aria-label="Hour" disabled={locked} value={time.slice(0, 2)} onchange={(e) => setTime(`${e.currentTarget.value}:${time.slice(3)}`)}>
          {#each Array(24) as _, h (h)}<option value={two(h)} disabled={over(`${two(h)}:50`)}>{two(h)}</option>{/each}
        </select>:<select aria-label="Minutes" disabled={locked} value={time.slice(3)} onchange={(e) => setTime(`${time.slice(0, 3)}${e.currentTarget.value}`)}>
          {#each [0, 10, 20, 30, 40, 50] as m (m)}<option value={two(m)} disabled={over(`${time.slice(0, 3)}${two(m)}`)}>{two(m)}</option>{/each}
        </select>
      </span>
    </div>
    <div class="quick">{#each QUICK as [name, t] (t)}<button class={[time === t && "on"]} disabled={locked || over(t)} onclick={() => setTime(t)}><b>{t}</b>{name}</button>{/each}</div>
  {/if}
</div>

<style>
  .cal { background: var(--panel); border-radius: var(--r14); padding: 10px 12px 12px; max-width: 460px; width: 100%; }
  /* under several months the time would be far from the day it belongs to: it goes above them */
  .timed { display: flex; flex-direction: column; }
  .timed > .time { order: -2; border-top: 0; margin-top: 0; padding-top: 0; }
  .timed > .quick { order: -1; margin-bottom: 10px; }
  .top { display: flex; align-items: center; justify-content: space-between; }
  .top b { font-size: 15px; font-weight: 600; }
  .top button { width: 44px; height: 40px; border: 0; background: none; font-size: 22px; color: var(--dim); }
  .grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 2px; }
  .wd { text-align: center; font-size: 11px; color: var(--faint); padding: 4px 0; }
  .d { height: 44px; border: 1px solid transparent; border-radius: 10px; background: none; font-size: 14px; font-variant-numeric: tabular-nums; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; padding: 0; }
  .d:hover:not(:disabled) { background: var(--raised); }
  .d:disabled { color: var(--faint); cursor: default; }
  .d.out { opacity: .4; }
  .d.gone { visibility: hidden; }
  .top.more { justify-content: center; height: 40px; margin-top: 6px; }
  .d.today { border-color: var(--line); }
  .d.on { background: var(--raised); border-color: var(--acc); font-weight: 600; }
  .dots { display: flex; gap: 3px; height: 6px; }
  i { display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: #9a9a9a; }
  i.published { background: #7fa9e6; } i.queued { background: var(--pick); } i.approved { background: var(--acc); }
  i.planned { background: none; box-shadow: inset 0 0 0 1px #9a9a9a; }
  .key { display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: 11px; color: var(--dim); padding: 8px 2px 0; }
  .key span { display: inline-flex; align-items: center; gap: 5px; }
  .list { border-top: 1px solid var(--hair); margin-top: 10px; padding-top: 10px; display: flex; flex-direction: column; gap: 2px; }
  .h { font-size: 13px; font-weight: 600; }
  .it { display: flex; align-items: center; gap: 10px; border: 0; background: none; padding: 4px; border-radius: 8px; text-align: left; font-size: 13px; color: var(--fg); }
  .it:hover:not(:disabled) { background: var(--raised); }
  .it:disabled { cursor: default; }
  .it img { width: 26px; height: 33px; object-fit: cover; border-radius: 3px; flex: none; }
  .it b { font-variant-numeric: tabular-nums; font-weight: 600; min-width: 38px; }
  .it span { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .it small { font-size: 11px; color: var(--dim); }
  .it.me b, .it.me small { color: var(--acc); }
  .time { display: flex; align-items: center; justify-content: space-between; border-top: 1px solid var(--hair); margin-top: 10px; padding-top: 10px; }
  .sel { display: inline-flex; align-items: center; gap: 4px; font-weight: 600; }
  select { appearance: none; height: 40px; width: 56px; text-align: center; text-align-last: center; border-radius: 10px; border: 1px solid #333; background: #1c1c1c; color: var(--fg); font: 600 16px var(--font); font-variant-numeric: tabular-nums; color-scheme: dark; }
  select:focus { outline: 2px solid var(--acc); }
  .quick { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; margin-top: 10px; }
  .quick button { height: 44px; border-radius: 10px; border: 1px solid var(--line); background: none; font-size: 11px; color: var(--dim); display: flex; flex-direction: column; align-items: center; justify-content: center; line-height: 1.25; }
  .quick b { font-size: 13px; color: var(--fg); font-weight: 600; }
  .quick .on { border-color: var(--acc); }
  .quick .on b { color: var(--acc); }
  .quick button:disabled { opacity: .35; }
</style>
