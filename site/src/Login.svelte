<script lang="ts">
  // The door. Inside Telegram it opens by itself; elsewhere the page shows a number, the
  // photographer picks the same one in the bot and the page goes on where it was.
  import { onMount } from "svelte";
  import { launchData } from "./lib/telegram";
  import Mark from "./ui/Mark.svelte";
  const BOT = "grain2yoke_agent";

  let step = $state<"auto" | "ask" | "number">(launchData ? "auto" : "ask");
  let note = $state(""), busy = $state(false);
  let login = $state.raw<{ id: string; code: string; number: number } | null>(null);
  const post = (path: string, body: object = {}) => fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  // what waited to be sent is in the browser's own store and goes out after the reload
  const enter = () => location.reload();

  onMount(() => {
    // pictures kept for the way without a network do not outlive the visit
    globalThis.caches?.delete("zerno-img-v1").catch(() => {});
    if (launchData) post("/api/login/telegram", { data: launchData }).then((r) => (r.ok ? enter() : ((step = "ask"), (note = "Telegram did not open it: this app is for one photographer.")))).catch(() => ((step = "ask"), (note = "The site does not answer.")));
    const look = () => document.visibilityState === "visible" && poll();
    const t = setInterval(look, 1500);
    document.addEventListener("visibilitychange", look);
    return () => (clearInterval(t), document.removeEventListener("visibilitychange", look));
  });

  async function start() {
    busy = true;
    note = "";
    try {
      const r = await post("/api/login/start");
      if (!r.ok) throw new Error((await r.json()).error);
      login = await r.json();
      step = "number";
    } catch (e) {
      note = e instanceof TypeError ? "The site does not answer." : (e as Error).message;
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
      if (state === "gone") ((login = null), (step = "ask"), (note = "That login is over. Start a new one."));
    } catch {}
    asking = false;
  }
</script>

<main>
  <Mark size={72} />
  <h1>grain</h1>
  {#if step === "auto"}<p>Opening…</p>
  {:else if step === "ask"}
    <p>A darkroom for one photographer.</p>
    <button class="go" disabled={busy} onclick={start}>Log in with Telegram</button>
    {#if note}<p class="note" role="alert">{note}</p>{/if}
    <a href="https://www.instagram.com/helios_m42/" rel="noreferrer">@helios_m42 on Instagram</a>
  {:else if login}
    <p>Press Start in the bot and pick this number there.</p>
    <b>{login.number}</b>
    <a class="go" href="https://t.me/{BOT}?start=login_{login.code}" target="_blank" rel="noreferrer">Open the bot</a>
    <p class="wait">Waiting for Telegram. The number is good for five minutes.</p>
  {/if}
</main>

<style>
  main { min-height: 100dvh; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 16px; padding: calc(env(safe-area-inset-top) + 24px) 24px calc(env(safe-area-inset-bottom) + 24px); text-align: center; background: #000; }
  h1 { margin: -4px 0 0; font-size: 32px; font-weight: 600; letter-spacing: -.03em; }
  p { margin: 0; max-width: 300px; font-size: 16px; line-height: 1.45; color: var(--dim); text-wrap: balance; }
  b { font-size: 96px; line-height: 1; font-weight: 600; letter-spacing: -.04em; font-variant-numeric: tabular-nums; margin: 8px 0; }
  .go { display: grid; place-items: center; width: min(320px, 100%); min-height: 56px; margin-top: 12px; border: 0; border-radius: 14px; background: var(--acc); color: var(--on-acc); font-size: 17px; font-weight: 600; }
  .go:disabled { opacity: .5; }
  .note { color: var(--acc); }
  .wait { font-size: 14px; }
  a:not(.go) { margin-top: 8px; padding: 12px; font-size: 15px; color: var(--dim); }
</style>
