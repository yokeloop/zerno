<script lang="ts">
  // VersionRow: an edit the agent rendered from the RAF. Thumbnail, name, time, what it
  // changed; A and B choose the two sides of the comparison.
  let { name, at, steps = [], src, a = false, b = false, onA, onB, onclick }: {
    name: string; at: string; steps?: string[]; src: string; a?: boolean; b?: boolean; onA?: () => void; onB?: () => void; onclick?: () => void;
  } = $props();
</script>

<div class={["vr", (a || b) && "on"]}>
  <button class="pic" {onclick}><img {src} alt="" loading="lazy" /></button>
  <div class="txt">
    <div class="top"><b>{name}</b><span class="at">{at}</span></div>
    <div class="steps">{#each steps.slice(0, 6) as s}<span>{s}</span>{/each}{#if steps.length > 6}<span>+{steps.length - 6}</span>{/if}</div>
  </div>
  {#if onA}<div class="ab"><button class={[a && "a"]} onclick={onA}>A</button><button class={[b && "b"]} onclick={onB}>B</button></div>{/if}
</div>

<style>
  .vr { display: grid; grid-template-columns: 48px 1fr auto; gap: 10px; align-items: center; padding: 8px; border-radius: var(--r10); }
  .vr.on { background: var(--raised); }
  .pic { width: 48px; height: 60px; padding: 0; border: 0; border-radius: 4px; overflow: hidden; background: var(--panel); }
  .pic img { width: 100%; height: 100%; object-fit: cover; }
  .top { display: flex; gap: 8px; align-items: baseline; }
  .at { color: var(--dim); font-size: 12px; }
  .steps { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
  .steps span { font-size: 11px; background: var(--panel); border-radius: 4px; padding: 1px 6px; color: var(--dim); }
  .ab { display: flex; gap: 4px; }
  .ab button { width: 28px; height: 28px; border-radius: 6px; border: 1px solid var(--line); background: none; font-size: 12px; color: var(--dim); }
  .ab .a { background: var(--fg); color: var(--bg); }
  .ab .b { background: var(--acc); color: var(--on-acc); border-color: var(--acc); }
</style>
