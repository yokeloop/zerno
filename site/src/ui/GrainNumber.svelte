<script lang="ts">
  // A number made of silver grains, one of them amber: the grains come together as the number
  // appears, and the amber one beats while the page waits. It is drawn from the page's own
  // letters: grains of falling size are thrown into the shape of the digits, the large ones first.
  import { motion } from "../lib/motion";
  let { value, waiting = false }: { value: number; waiting?: boolean } = $props();

  const W = 300, H = 200;
  interface Grain { x: number; y: number; r: number; dx: number; dy: number; late: number }
  let grains = $state.raw<Grain[]>([]);

  /** The same number always gives the same grains. */
  function dice(seed: number): () => number {
    let a = seed * 2654435761;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  async function grow(n: number): Promise<Grain[]> {
    const font = `700 232px "Inter Variable", Inter, sans-serif`;
    await document.fonts.load(font, "0123456789").catch(() => {});
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.font = font;
    g.textAlign = "center";
    g.textBaseline = "alphabetic";
    g.fillText(String(n), W / 2, H - 15);
    const px = g.getImageData(0, 0, W, H).data;
    const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && px[(Math.round(y) * W + Math.round(x)) * 4 + 3] > 128;
    const rnd = dice(n), out: Grain[] = [];
    for (const r of [8.5, 6.5, 5, 3.8, 2.8, 2, 1.4])
      for (let i = 0; i < 1500; i++) {
        const x = rnd() * W, y = rnd() * H, e = r * 0.86;
        if (!inside(x, y) || !inside(x + e, y) || !inside(x - e, y) || !inside(x, y + e) || !inside(x, y - e)) continue;
        if (out.some((o) => (o.x - x) ** 2 + (o.y - y) ** 2 < (o.r + r + 0.9) ** 2)) continue;
        const a = rnd() * Math.PI * 2, d = 40 + rnd() * 130;
        out.push({ x, y, r, dx: Math.cos(a) * d, dy: Math.sin(a) * d, late: rnd() * 160 });
      }
    return out;
  }
  $effect(() => {
    let alive = true;
    grow(value).then((g) => alive && (grains = g));
    return () => (alive = false);
  });
  // the amber one: a large grain near the middle
  const amber = $derived(grains.reduce((b, g, i) => (g.r === grains[0]?.r && Math.hypot(g.x - W / 2, g.y - H / 2) < Math.hypot((grains[b]?.x ?? 1e4) - W / 2, (grains[b]?.y ?? 1e4) - H / 2) ? i : b), 0));
  function gather(node: SVGElement, g: Grain) {
    node.animate([{ transform: `translate(${g.dx}px, ${g.dy}px)`, opacity: 0 }, { transform: "none", opacity: 1 }], { duration: motion(620), delay: motion(g.late), easing: "cubic-bezier(.16, .8, .2, 1)", fill: "backwards" });
  }
</script>

<svg viewBox="0 0 {W} {H}" role="img" aria-label={String(value)}>
  {#key value}{#each grains as g, i (i)}<circle cx={g.x.toFixed(1)} cy={g.y.toFixed(1)} r={g.r} class={{ amber: i === amber, beat: i === amber && waiting }} use:gather={g} />{/each}{/key}
</svg>

<style>
  svg { display: block; width: min(300px, 100%); aspect-ratio: 3 / 2; overflow: visible; }
  circle { fill: var(--fg); }
  .amber { fill: var(--acc); transform-box: fill-box; transform-origin: center; }
  .beat { animation: beat 1.8s 1s ease-in-out infinite; }
  @keyframes beat { 50% { transform: scale(1.55); } }
</style>
