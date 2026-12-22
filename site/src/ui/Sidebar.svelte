<script lang="ts">
  // Sidebar: the desktop's way around — the mark, selections, albums, queue, and at the
  // bottom what the agent has to do and when the page last heard from the site.
  import { byStage, stageNote } from "../lib/stage";
  import type { Summary } from "../lib/types";
  import Mark from "./Mark.svelte";
  let { list, here, waiting, synced, offline, go }: { list: Summary[]; here: string; waiting: number; synced: string; offline: boolean; go: (to: string) => void } = $props();
</script>

<aside class="sb">
  <button class="brand" onclick={() => go("/")}><Mark size={24} /><b>grain</b></button>
  {#each byStage(list) as g (g.key)}
    <div class="caps h"><i class={g.key}></i>{g.label}</div>
    {#each g.list as s (s.slug)}
      <button class={["row", here === `/s/${s.slug}` && "on", g.key === "published" && "past"]} onclick={() => go(`/s/${s.slug}`)}><span class="t">{s.title}</span><span class="n">{stageNote(s)}</span></button>
    {/each}
  {:else}
    <div class="none">No selections yet</div>
  {/each}
  <div class="caps h">Posts</div>
  <button class={["row", here.startsWith("/albums") && "on"]} onclick={() => go("/albums")}><span class="t">Albums</span></button>
  <button class={["row", here === "/queue" && "on"]} onclick={() => go("/queue")}><span class="t">Queue</span></button>
  <div class="foot">
    <button class={["st", here === "/agent" && "on"]} onclick={() => go("/agent")}><span class="dot" style:background={waiting ? "var(--acc)" : "var(--faint)"}></span>{waiting ? `${waiting} ${waiting === 1 ? "edit waits" : "edits wait"} for the agent` : "Nothing waits for the agent"}</button>
    <div class="st dim"><span class="dot" style:background={offline ? "var(--rej)" : "var(--pick)"}></span>{offline ? "Offline — changes wait here" : `Synced · ${synced}`}</div>
  </div>
</aside>

<style>
  .sb { background: var(--bg); border-right: 1px solid var(--hair); display: flex; flex-direction: column; padding: 14px 10px; gap: 2px; min-height: 0; height: 100%; overflow: auto; }
  .brand { display: flex; align-items: center; gap: 9px; padding: 4px 10px 14px; background: none; border: 0; }
  .brand b { font-size: 17px; letter-spacing: -0.02em; }
  .h { padding: 14px 10px 4px; display: flex; align-items: center; gap: 7px; }
  .h i { width: 7px; height: 7px; border-radius: 50%; }
  .sort { box-shadow: inset 0 0 0 1.5px var(--dim); } .ready { background: var(--acc); } .posts { background: var(--pick); } .published { background: var(--group); }
  .past .t { color: var(--dim); }
  .row { display: flex; align-items: center; gap: 10px; padding: 7px 10px; border-radius: 8px; font-size: 13px; background: none; border: 0; text-align: left; width: 100%; }
  .row:hover { background: var(--raised); }
  .row.on { background: var(--raised); }
  .t { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .n { color: var(--dim); font-size: 12px; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .none { color: var(--faint); font-size: 12px; padding: 4px 10px; }
  .foot { position: sticky; bottom: -14px; background: var(--bg); padding-bottom: 14px !important; margin-top: auto; border-top: 1px solid var(--hair); padding: 12px 8px 0; display: flex; flex-direction: column; gap: 8px; }
  .st { display: flex; gap: 8px; align-items: center; font-size: 12px; background: none; border: 0; padding: 0; text-align: left; }
  .st.on { color: var(--acc); }
  .dim { color: var(--dim); }
  .dot { width: 8px; height: 8px; border-radius: 4px; flex: none; }
</style>
