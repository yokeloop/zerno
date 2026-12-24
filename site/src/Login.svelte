<script lang="ts">
  // The door. Inside Telegram it opens by itself; elsewhere the page shows a number, the
  // photographer picks the same one in the bot and the page goes on where it was.
  import { onMount } from "svelte";
  import { launchData } from "./lib/telegram";
  import GrainNumber from "./ui/GrainNumber.svelte";
  import Mark from "./ui/Mark.svelte";
  const BOT = "grain2yoke_agent", GOOD = 5 * 60;

  let step = $state<"auto" | "ask" | "number">(launchData ? "auto" : "ask");
  let title = $state(""), note = $state(""), busy = $state(false), left = $state(GOOD);
  let login = $state.raw<{ id: string; code: string; number: number; until: number } | null>(null);
  const post = (path: string, body: object = {}) => fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  // what waited to be sent is in the browser's own store and goes out after the reload
  const enter = () => location.reload();
  const stop = (t: string, n: string) => ((login = null), (step = "ask"), (title = t), (note = n));
  const silent = () => stop("No answer", "The site is not there right now. Nothing you did is lost.");

  onMount(() => {
    // pictures kept for the way without a network do not outlive the visit
    globalThis.caches?.delete("zerno-img-v1").catch(() => {});
    if (launchData) post("/api/login/telegram", { data: launchData }).then((r) => (r.ok ? enter() : stop("Not your darkroom", "grain works for one photographer. The photos are on Instagram."))).catch(silent);
    const look = () => document.visibilityState === "visible" && poll();
    const t = setInterval(look, 1500), c = setInterval(() => login && (left = Math.max(0, Math.round((login.until - Date.now()) / 1000))), 500);
    document.addEventListener("visibilitychange", look);
    return () => (clearInterval(t), clearInterval(c), document.removeEventListener("visibilitychange", look));
  });

  async function start() {
    busy = true;
    try {
      const r = await post("/api/login/start");
      if (r.status === 429) stop("Too many tries", "Wait five minutes and start again.");
      else if (!r.ok) silent();
      else {
        login = { ...(await r.json()), until: Date.now() + GOOD * 1000 };
        left = GOOD;
        step = "number";
      }
    } catch {
      silent();
    }
    busy = false;
  }
  let asking = false;
  async function poll() {
    if (!login || asking) return;
    asking = true;
    try {
      const { state } = await (await post("/api/login/poll", { id: login.id })).json();
      if (state === "yes") return enter();
      if (state === "gone") stop("That login is over", "The time ran out, or another number was picked in the bot.");
    } catch {}
    asking = false;
  }
</script>

<main class={step}>
  {#if step === "number" && login}
    <h1>Pick this number in the bot</h1>
    <GrainNumber value={login.number} waiting />
    <div class="act">
      <a class="go" href="https://t.me/{BOT}?start=login_{login.code}" target="_blank" rel="noreferrer">Open the bot</a>
      <p>Press Start at the bottom of the chat, or just write anything to the bot.</p>
      <p class="left">The number is good for <span>{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</span></p>
    </div>
  {:else}
    <div class="brand"><Mark size={104} gather={step === "auto" || !title} /></div>
    {#if step === "auto"}<h1>grain</h1>
    {:else}
      <div class="say"><h1>{title || "grain"}</h1><p role={note ? "alert" : undefined}>{note || "A darkroom for one photographer."}</p></div>
      <div class="act">
        <button class="go" disabled={busy} onclick={start}>{title ? "Start again" : "Log in with Telegram"}</button>
        <a class="ig" href="https://www.instagram.com/helios_m42/" target="_blank" rel="noreferrer">See the photos on Instagram</a>
      </div>
    {/if}
  {/if}
</main>

<style>
  /* three rows on a phone, the button where the thumb is; one column in the middle of a wide screen */
  main { position: fixed; inset: 0; z-index: 60; display: grid; grid-template-rows: 1fr auto 1fr; justify-items: center; gap: 36px; padding: calc(env(safe-area-inset-top) + 32px) 24px calc(env(safe-area-inset-bottom) + 28px); text-align: center; background: #000; overflow: auto; }
  h1 { margin: 0; font-size: 32px; line-height: 1.15; font-weight: 600; letter-spacing: -.03em; text-wrap: balance; }
  .number h1 { align-self: end; font-size: 26px; letter-spacing: -.02em; max-width: 280px; }
  p { margin: 0; max-width: 300px; font-size: 16px; line-height: 1.45; color: var(--dim); text-wrap: balance; }
  .brand { align-self: end; }
  .say { display: grid; gap: 10px; justify-items: center; }
  .act { align-self: end; width: min(340px, 100%); display: grid; gap: 14px; justify-items: center; }
  .go { display: grid; place-items: center; width: 100%; min-height: 58px; border: 0; border-radius: 16px; background: var(--fg); color: #000; font-size: 17px; font-weight: 600; }
  .go:active { opacity: .7; } .go:disabled { opacity: .5; }
  .act p { font-size: 15px; } .left { margin-top: -12px !important; } .act span { color: var(--fg); font-variant-numeric: tabular-nums; }
  .ig { min-height: 44px; display: grid; place-items: center; padding: 0 14px; font-size: 15px; color: var(--dim); }
  .auto { grid-template-rows: 1fr 1fr; } .auto h1 { align-self: start; }
  @media (min-width: 900px), (max-height: 560px) { main { grid-template-rows: auto; align-content: center; gap: 32px; } .auto { grid-template-rows: auto; } .number { gap: 40px; } }
</style>
