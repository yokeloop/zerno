# Handoff, 2026-12-24 18:30 Bangkok: family album, the login of grain, the agent in Telegram

For the session that goes on after a compact, or a fresh one. The photographer writes in Russian and is answered in Russian, plainly, without anglicisms. What was done and decided today: the two top entries of `docs/journal.md`. The rules: `CLAUDE.md`. This file holds only what is under way and how to finish it.

## 1. Running now: the family album

- `site apply` of 334 frames (pid 4142150), about 1.7 frames a minute, 218 done at 18:20. After it `finish2.sh` (copy: `~/.cache/zerno/tools/finish2.sh`) carries what was edited meanwhile (1882, 963, 1585) and runs `pnpm zerno moments push family`. Both are detached from Claude Code and survive a restart of it, not of the laptop.
- Logs: `/tmp/claude-1000/s/705398084311/scratchpad/apply-family2.log` (count: `grep -c "→ render"`, refusals: `grep "left waiting"`) and `finish.log` beside it, which ends with `exit 0`.
- Until it ends: no `pnpm zerno site deploy` (it restarts the site), no OmaRAW, the laptop awake. Heavy browser checks slow it down. The page alone may go out: `pnpm site:build` and `rsync -a --delete -e "ssh -p 49222" site/dist/ mrbzzz@100.96.179.125:/srv/zerno-site/app/dist/`.
- If a process is gone before `exit`: run `pnpm zerno site apply <ids still pending in family>`, then `pnpm zerno moments push family`. Both go on from where they stopped. The title, the cover (#1911) and the scenes are in `~/.local/state/zerno/moments/family.json`.
- Then check: `https://moments.x9b.dev/family` opens with the password (`pnpm zerno moments password family`), 342 photos, days and captions in place, a single download, `full.zip` and `screen.zip` whole (`unzip -tq`), 390 px and 1440 px wide. Then the preview check of `CLAUDE.md` (`calib-edits.ts`, limit 11.58). Give the photographer the link and the password for Лазарь.

## 2. Next: switch the login on (agreed: «после семейного альбома»)

Written, tested (`test/site-auth.test.ts`) and pushed: `src/site/auth.ts`, `site/src/Login.svelte`, `deploy/site/compose.yml`; bot side `~/grain/bot/door.go` on `main`. The photographer's cloud password in Telegram is on. Screens: the lowest row of the grain canvas.

Order, so that nothing stands open or cut off:

1. `/srv/zerno-site/data/auth.json` on fermi, mode 600, owner 1000: `{"owner": <TELEGRAM_OWNER_ID of ~/.config/zerno/telegram.env>, "bot": <number before the colon of TELEGRAM_BOT_TOKEN>, "epoch": 1}`. Without it the new server does not start.
2. DNS in Cloudflare, zone `x9b.dev`: add A `grain-agent.x9b.dev` → `100.96.179.125`, not proxied. Token and zone id: `~/dotfiles/memos/DEMENTION.md`, never print them.
3. `pnpm zerno site deploy` (server, `auth.ts`, page). At this moment the site is still tailnet only by its old labels. Check: without a cookie `/api/selections` and `/img/…` answer 401.
4. Dokploy: put `deploy/site/compose.yml` into stack `site` (`composeId` `zYVi0YWG9lMv_AIaK6jdS`, `dokploy-fermi`), change only `composeFile`, leave its environment, deploy. This adds `ZERNO_AGENT_HOST` and the two routes.
5. `~/.config/zerno/site.env`: `ZERNO_SITE_URL=https://grain-agent.x9b.dev`. Check `pnpm zerno site list`. Links that the commands print and the button of `src/notify.ts` use `cfg.url`: they must point the photographer to `https://photo.x9b.dev`, so split the two addresses in `src/cli.ts`.
6. The bot: add to `~/.config/grain-bot/env` on dirac `GRAIN_SITE=https://grain-agent.x9b.dev` and `GRAIN_SITE_TOKEN=<botKey(ZERNO_SITE_TOKEN) of src/site/auth.ts>`, over stdin. From `~/grain`, branch `main`: `mise x -- ./deploy/bot.sh`, then `ssh -p 49222 mrbzzz@100.92.178.47 .local/bin/grain-bot profile` (sets the Open grain button).
7. DNS: remove the A record of `photo.x9b.dev` → tailnet; the wildcard `*.x9b.dev` (public) takes over. Only now is the site open.
8. From outside the tailnet's address (`curl --resolve photo.x9b.dev:443:88.216.191.147`): page 200, every `/api/…`, `/img/…`, `/looks/…` 401, `/api/agent/…` and `/api/bot/…` 404; `grain-agent.x9b.dev` by the public address 403.
9. The phone's OwnTracks posts to `/api/track` with its own password and goes on working. `pnpm site:dev` and `canvas.mjs` take the agent's token by themselves.
10. Ask the photographer to try: Open grain in the bot; the installed app (number); the computer. Watch `docker logs` of the site and `journalctl --user -u grain-bot`.
11. Write it down: `CLAUDE.md` («tailnet only» in the review site section and in «Servers»), `README.md`, `~/dotfiles/pool/machines/{fermi,dirac}.md`.

Way back: the old labels in Dokploy and the A record of `photo.x9b.dev` make the site tailnet only again; the login may stay.

Not proven: the signature of the real Telegram (tested with a key of our own), the swipe and the Back button inside its app.

## 3. To be planned with the photographer: writing to the agent through the bot

Asked for on 2026-12-24, full access chosen, then stopped: «Подожди, не делай. Давай спланируем и подумаем». Build nothing more before a yes.

- The means: Claude Code channels, a research preview: an MCP server with the capability `claude/channel` pushes messages into an open session. A channel of one's own needs `--dangerously-load-development-channels server:<name>` at every start; a running session cannot take one on. The official Telegram plugin polls the bot itself, so it cannot share ours. Docs: https://code.claude.com/docs/en/channels.md and channels-reference.md.
- Proposed: our bot stays the only one. It keeps the owner's words, the laptop takes them over ssh (`grain-bot listen`), answers go back by `grain-bot say`. That half is on the branch `agent-in-telegram` of `yokeloop/grain`, tested, not deployed. Missing: the MCP server on the laptop, which must listen only when the session was started as the channel, or another session would swallow the messages.
- Waiting for the photographer's answer: this session or one of its own (proposed: this one); buttons for the usual jobs besides plain words; a confirmation by a button before deleting, publishing or opening something (proposed: yes); two messages a job; voice messages later, by whisper on feynman.
- Unknown: whether `--resume` with the flag keeps a long conversation. Try it on an empty session first.

## 4. Later

- 47 edits wait for the word «перенеси», mostly `one-window` and `window-shopping`: carry them, then draft posts.
- Move the review site and the album pages from zerno to `yokeloop/grain` (the photographer's wish).
- Unconfirmed places of queued posts: see the journal.
- `docs/pipeline.md` and the tools in `~/.cache/zerno/tools/`: `redate2.mjs` (a new date for an approved post, only on the photographer's word), `canvas-place.py` with `~/.cache/zerno/atlas.py` (screens of the site onto the canvas), `trial.mjs` (a trial server for the login), `mcv.py` (the moments canvas).

## Canvases

- grain: https://claude.ai/artifact/84hDDpBP6DPPDYzxT8bovC, slug `3933fb8f-7447-4b09-aa1d-60eb7bb31cc5`, last version `1798110884-26d7`.
- moments: https://claude.ai/artifact/REw6v8WmyDdt79Hv4hvrF9, slug `c44d56a0-de7f-4f09-8207-47522ab10000`, last version `1798105241-623b`.
- Update: `site/scripts/canvas.mjs`, `atlas.py`, `upload_asset`, `canvas-place.py` with the new ids, `publish_files` in patch mode with the live version. Never say «опубликовал» about a canvas, say «обновил».

## Next steps

1. See how the album stands (section 1); when it is out, check it and give the link.
2. Switch the login on (section 2), step by step, and ask the photographer to try it.
3. Go on planning the agent in Telegram (section 3).

Skills: `journal` at the end; `series` and `queue` when the photographer says so; `grill:grill` suits section 3.
