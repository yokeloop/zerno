<script lang="ts">
  // Badge: the state of a post or an edit.
  let { status }: { status: "draft" | "approved" | "queued" | "published" | "pending" | "rendered" | "no preview" } = $props();
</script>

<span class={["badge", status.replace(" ", "-")]}>{status}</span>

<style>
  .badge { display: inline-block; font-size: 11px; padding: 2px 8px; border-radius: 10px; background: var(--raised); color: var(--dim); white-space: nowrap; }
  .approved, .rendered { background: #1f3326; color: var(--pick); }
  .queued, .pending { background: #3a2f17; color: var(--acc); }
  .published { background: #1d2540; color: var(--group); }
</style>
