<script lang="ts">
  // TopBar: back on the left, the title in the middle, actions on the right.
  import type { Snippet } from "svelte";
  let { title, sub = "", back, actions, lead, large = false }: { title: string; sub?: string; back?: () => void; actions?: Snippet; lead?: Snippet; large?: boolean } = $props();
</script>

<header class={["tb", large && "large"]}>
  <div class="side">{#if back}<button class="back" onclick={back} aria-label="Back">‹</button>{:else if lead}{@render lead()}{/if}</div>
  <div class="t"><b>{title}</b>{#if sub}<span>{sub}</span>{/if}</div>
  <div class="side r">{#if actions}{@render actions()}{/if}</div>
</header>

<style>
  .tb { display: grid; grid-template-columns: minmax(48px, auto) 1fr minmax(48px, auto); align-items: center; gap: 8px; padding: calc(env(safe-area-inset-top) + 6px) 8px 6px; background: var(--bg); border-bottom: 1px solid var(--hair); position: sticky; top: 0; z-index: 5; }
  .t { text-align: center; min-width: 0; }
  .t b { display: block; font-weight: 600; font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .t span { display: block; font-size: 12px; color: var(--dim); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .side { display: flex; align-items: center; gap: 4px; }
  .side.r { justify-content: flex-end; }
  .large { grid-template-columns: auto 1fr auto; padding: calc(env(safe-area-inset-top) + 14px) 16px 10px; border-bottom: 0; }
  .large .t { text-align: left; }
  .large .t b { font-size: 26px; letter-spacing: -0.02em; }
  @media (min-width: 900px) {
    .tb { grid-template-columns: auto 1fr auto; padding-left: 16px; padding-right: 24px; min-height: 52px; }
    .side:empty { display: none; }
    .t { text-align: left; }
    .side:not(:has(*)) + .t { padding-left: 8px; }
  }
  /* inside Telegram on the phone: its header above ours has the Back and says where one is, so ours
     keeps only what is not there; the root screens are named by the tab bar */
  @media (max-width: 899px) {
    :global(.tg) .back { display: none; }
    :global(.tg) .large { display: none; }
    :global(.tg) .tb:not(.large) { grid-template-columns: 1fr auto; padding: 2px 12px 8px 16px; min-height: 48px; }
    :global(.tg) .tb:not(.large) .side:not(.r) { display: none; }
    :global(.tg) .tb:not(.large) .t { text-align: left; }
    :global(.tg) .tb:not(.large) .t b { font-size: 17px; }
    :global(.tg) .tb:not(.large) .t span { font-size: 13px; }
  }
  .back { background: none; border: 0; font-size: 28px; line-height: 1; padding: 4px 12px; }
</style>
