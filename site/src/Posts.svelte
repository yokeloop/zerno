<script lang="ts">
  // Albums and the queue: the posts the agent makes from the picks, and the ones waiting
  // for their day. The posts come to the site with the next stage; until then this says
  // where they are.
  import Mark from "./ui/Mark.svelte";
  let { kind }: { kind: "albums" | "queue" } = $props();
</script>

<main class="empty">
  <div class="dim"><Mark size={64} /></div>
  <b>{kind === "albums" ? "No albums here yet" : "Nothing in the queue"}</b>
  <p>{kind === "albums"
    ? "Albums of ten frames with their caption come here when the agent makes a series from your picks («собери посты»). Until then they are in the post folders on the laptop."
    : "Posts you approve go into the queue with their date; the timer on dirac publishes one a day at 16:20."}</p>
</main>

<style>
  .empty { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 14px; padding: 80px 36px; max-width: 460px; margin: 0 auto; }
  .dim { opacity: .45; }
  b { font-size: 19px; font-weight: 600; }
  p { font-size: 14px; color: var(--dim); line-height: 1.5; margin: 0; }
</style>
