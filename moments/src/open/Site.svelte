<script lang="ts">
  // The photographer's own page and the open series behind it: everybody may look, nothing can be
  // changed or taken away in full size. One wide frame opens the page, the series follow as strips.
  import HomePage from "./Home.svelte";
  import Series from "./Series.svelte";
  import type { Home } from "./lib.ts";
  const slug = location.pathname.replace(/^\/|\/$/g, "");
  let home = $state.raw<Home>(), failed = $state(false);
  fetch("/open.json").then(async (r) => { if (!r.ok) throw new Error(String(r.status)); home = await r.json(); }).catch(() => (failed = true));
</script>

{#if home}
  {#if slug}<Series {slug} {home} />{:else}<HomePage {home} />{/if}
{:else if failed}<p class="wait">The page did not load. Try again in a minute.</p>{/if}

<style>
  .wait { min-height: 100dvh; display: grid; place-items: center; color: var(--dim); }
</style>
