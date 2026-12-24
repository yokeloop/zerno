<script lang="ts">
  import { here, size, type Album } from "../lib.ts";
  let { zips }: { zips: Album["zips"] } = $props();
</script>

<div>
  {#if zips.full}<a class="main" href="{here}/full.zip">Скачать все фотографии<small>Один архив, полный размер, {size(zips.full)}</small></a>{/if}
  {#if zips.screen}<a href="{here}/screen.zip">Облегчённый архив<small>Для телефона, {size(zips.screen)}</small></a>{/if}
</div>

<style>
  div { flex: 0 1 620px; display: flex; flex-wrap: wrap; gap: 10px; }
  a { flex: 1 1 250px; display: flex; flex-direction: column; justify-content: center; gap: 2px; min-height: 64px; padding: 10px 22px; border: 1px solid var(--line); border-radius: 12px; text-decoration: none; font-weight: 600; line-height: 1.3; }
  small { font-size: 14px; font-weight: 400; color: var(--dim); }
  .main { background: var(--fg); border-color: var(--fg); color: #000; }
  .main small { color: #444; }
</style>
