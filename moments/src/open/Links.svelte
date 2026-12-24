<script lang="ts">
  // Where else the photographer is: the name of the place and the name there.
  import type { Home } from "./lib.ts";
  let { links }: { links: Home["links"] } = $props();
</script>

<p>{#each links as l (l.url)}<a href={l.url} rel="me noopener" target="_blank"><b>{l.name}</b> {l.as}</a>{/each}</p>

<style>
  p { display: flex; flex-wrap: wrap; gap: 0 28px; }
  a { display: inline-flex; gap: .4em; align-items: center; min-height: 44px; color: var(--dim); text-decoration: none; }
  a:hover { color: var(--fg); }
  b { font-weight: 500; color: var(--fg); text-decoration: underline; text-underline-offset: 4px; text-decoration-color: #5c5c5c; }
</style>
