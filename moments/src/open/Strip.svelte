<script lang="ts">
  // A series as a strip of film: frames of one height, whole, side by side; it runs out of the
  // window on the right and is pushed along with the finger or the wheel. The whole strip is the link.
  import type { Photo } from "../../../src/moments/server.ts";
  import { pic } from "./lib.ts";
  let { slug, photos, title }: { slug: string; photos: Photo[]; title: string } = $props();
</script>

<a class="strip" href="/{slug}" aria-label={title}>
  {#each photos as p, i (p.file)}<img src={pic(slug, "s", p)} alt="" loading={i < 6 ? "eager" : "lazy"} decoding="async" draggable="false" style:aspect-ratio={p.w / p.h} />{/each}
</a>

<style>
  .strip { display: flex; gap: 4px; overflow-x: auto; scrollbar-width: none; padding: 0 var(--side); scroll-padding: 0 var(--side); overscroll-behavior-x: contain; }
  img { flex: none; display: block; height: 300px; width: auto; background: #0d0d0d; }
  /* the last frame is always cut by the edge: it says that there is more */
  @media (min-width: 900px) { .strip { gap: 6px; } img { height: clamp(300px, 27vw, 460px); } }
</style>
