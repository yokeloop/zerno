<script lang="ts">
  // Mark: grain's sign, a cluster of silver grains with the amber one the photographer picks.
  // `gather` plays the loading move: the grains come in from the edge to the cluster.
  let { size = 24, gather = false }: { size?: number; gather?: boolean } = $props();
  const G = [[33, 41, 7], [64, 35, 8], [68, 58, 6.5], [44, 67, 7.5], [27, 58, 4.5], [52, 25, 5], [78, 45, 4], [60, 74, 3.5], [36, 25, 2.6], [21, 45, 2.2]];
</script>

<svg width={size} height={size} viewBox="0 0 100 100" class={[gather && "gather"]} aria-label="grain" role="img">
  {#each G as [x, y, r], i}<circle cx={x} cy={y} {r} fill="#ECECEC" style:--dx="{(x - 50) * 0.9}px" style:--dy="{(y - 50) * 0.9}px" style:--d="{i * 60}ms" />{/each}
  <circle cx="50" cy="50" r="10" fill="#E8B04B" />
</svg>

<style>
  svg { display: block; flex: none; }
  .gather circle { animation: in 1.1s cubic-bezier(.2, .7, .2, 1) both; animation-delay: var(--d); }
  @keyframes in { from { opacity: 0; transform: translate(var(--dx), var(--dy)); } to { opacity: 1; transform: none; } }
  @media (prefers-reduced-motion: reduce) { .gather circle { animation: none; } }
</style>
