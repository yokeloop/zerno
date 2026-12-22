<script lang="ts">
  // PostState: where a post stands — draft, approved, queued, published.
  import type { PostState } from "../../../src/site/compose";
  let { state, off = false }: { state: PostState; off?: boolean } = $props();
</script>

<span class={["st", state]}>{off ? "coming off" : state}</span>

<style>
  .st { flex: none; font-size: 11px; line-height: 1.3; padding: 3px 8px; border-radius: 10px; background: #2a2a2a; color: var(--fg); white-space: nowrap; }
  .approved { background: var(--acc); color: var(--on-acc); }
  .queued { background: #2f4a36; color: #bfe6c8; }
  .published { background: #1e2a3a; color: #a8c7fa; }
</style>
