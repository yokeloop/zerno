<script lang="ts">
  // What the agent has to do: the edits that wait to be carried into the RAF, oldest
  // first, and the ones rendered lately. The agent works when asked in the terminal
  // («перенеси правки»), so this screen says what to ask for.
  import type { AgentStatus } from "./lib/types";
  let { status, go }: { status: AgentStatus | null; go: (to: string) => void } = $props();
  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");
</script>

<main class="ag">
  {#if !status}
    <div class="muted pad">Asking the site…</div>
  {:else}
    <section>
      <h2>Waiting for the agent · {status.waiting.length}</h2>
      {#if status.waiting.length}
        <p class="muted">Ask in the terminal: «перенеси правки с сайта». The agent renders each one from the RAF and it comes back here.</p>
        <div class="list">
          {#each status.waiting as e (e.id)}
            <button class="it" onclick={() => go(`/s/${e.sel}?f=${e.id}`)}><img src="/img/{e.id}-s.jpg?v={e.v}" alt="" loading="lazy" /><span class="t">{e.file}<small>edited {when(e.at)}</small></span><span class="ring"></span></button>
          {/each}
        </div>
      {:else}
        <p class="muted">Nothing waits: every edit is rendered.</p>
      {/if}
    </section>
    {#if status.done.length}
      <section>
        <h2>Rendered lately</h2>
        <div class="list">
          {#each status.done as e (e.id)}
            <button class="it" onclick={() => go(`/s/${e.sel}?f=${e.id}`)}><img src={e.rv ? `/img/${e.id}-rs-${e.rv}.jpg` : `/img/${e.id}-s.jpg?v=${e.v}`} alt="" loading="lazy" /><span class="t">{e.file}<small>rendered {when(e.done)}</small></span><span class="ok">✓</span></button>
          {/each}
        </div>
      </section>
    {/if}
  {/if}
  <button class="out" onclick={() => fetch("/api/logout", { method: "POST" }).then(() => location.reload())}>Log out on this device</button>
</main>

<style>
  .ag { padding: 8px 14px 24px; max-width: 820px; margin: 0 auto; }
  h2 { font-size: 15px; font-weight: 600; margin: 18px 0 4px; }
  p { font-size: 13px; margin: 0 0 10px; }
  .pad { padding: 30px 0; text-align: center; }
  .list { display: flex; flex-direction: column; gap: 4px; }
  .it { display: flex; align-items: center; gap: 12px; padding: 6px; border-radius: 10px; background: none; border: 0; text-align: left; }
  .it:hover { background: var(--panel); }
  .it img { width: 44px; height: 55px; object-fit: cover; border-radius: 4px; background: var(--panel); }
  .t { flex: 1; display: flex; flex-direction: column; font-size: 13px; min-width: 0; }
  small { color: var(--dim); font-size: 12px; }
  .ring { width: 9px; height: 9px; border-radius: 50%; box-shadow: 0 0 0 2px var(--acc); margin-right: 6px; }
  .out { display: block; width: 100%; min-height: 52px; margin-top: 28px; border: 1px solid var(--line); border-radius: 12px; background: none; font-size: 15px; }
  .ok { color: var(--pick); margin-right: 6px; }
</style>
