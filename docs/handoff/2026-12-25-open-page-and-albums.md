# Handoff, 2026-12-25 00:30 Bangkok: the open page is live, what to do next is open

For the session after a compact, or a fresh one. The photographer writes in Russian and is answered in Russian, plainly, without anglicisms. **The photographer wants to think first about what comes next: start with a short state and ask, build nothing of section 3 before a yes.**

Not repeated here: what was done and the state of posts and frames, the two top entries of `docs/journal.md`; the rules, `CLAUDE.md` («The login of the review site», «The photographer's own page»); the plan of albums, wide frames and the page, `docs/plans/albums-and-the-open-site.md`. The handoff of 2026-12-24 is done except its section 3 (writing to the agent through the bot), still only a plan: «Подожди, не делай. Давай спланируем и подумаем».

## 1. Running

Nothing runs in the background except `pnpm site:dev` on port 5174 of the laptop (grain's page against the live site, with the agent's token). All repositories are pushed and clean: `~/zerno`, `~/grain`, `~/dotfiles`.

| What | Where | Goes out with |
|---|---|---|
| grain, behind the Telegram login | https://photo.x9b.dev; for commands `grain-agent.x9b.dev` | `pnpm zerno site deploy` (restarts); the page alone: `pnpm site:build` and rsync of `site/dist/` to `/srv/zerno-site/app/dist/`, no restart |
| the photographer's page, open | https://helios-m42.x9b.dev | content `pnpm zerno open push`; code `pnpm zerno moments deploy` (restarts the family albums too: see first that nobody downloads) |
| the family album, password | https://moments.x9b.dev/family | `pnpm zerno moments push family` |
| the bot | `grain-bot` on dirac, `~/grain` | `mise x -- ./deploy/bot.sh` |

## 2. Can be done without a question

1. When the photographer says In a Hurry is finished: `pnpm zerno site apply` (13 edits waited at the time of writing), the preview check (`calib-edits.ts`, two to four minutes in the browser, run it in the background; limit 11.58, last 10.70), then `pnpm zerno open push`.
2. When posts are approved: `pnpm zerno site queue`; it also tells the site what went out and refreshes the open page.
3. Drafts from a selection once it is Finished; a post needs exactly 10 frames.
4. The canvases, which lag behind the pages: grain (Albums with the family page, the months in Queue and in a post, the login text, the layout inside Telegram; the photographer has not yet said how that layout looks on the phone), and the open page (its line says «street photography is my hobby», the page says «photography»). Tools: `site/scripts/canvas.mjs`, `~/.cache/zerno/tools/{canvas-open,canvas-open3}.mjs` (the open page; they need a local server of `moments/dist` and `~/.cache/zerno/moments/_open`), then `upload_asset` and `publish_files` in patch mode. Say «обновил», never «опубликовал».

## 3. Proposed, waiting for a yes

1. Closing a selection for good and a button in grain that opens its album on the page. Decided: only to look at afterwards, rejected frames struck off and never offered again, the photographer alone may open it again. To design: the state in `site.db`, the refusals in the server, the button, and how `open push` learns of it (now the list is `open.json` on the laptop, and only the laptop can push).
2. Wide frames: «Wide 12:5» and «16:5» in the crop with the lines of the cuts, 3 or 4 slides in a post, `POST_FRAMES` counting slides. The trial: `~/.cache/zerno/wide/trial.png`.
3. The bot: anybody but the photographer gets the open page.
4. A post that went out should reach the open page by itself; now it needs the laptop.
5. Later: Threads, stickers, private shoots as albums behind a password, the move of the sites to `yokeloop/grain`, writing to the agent through the bot.

## 4. Waits on the photographer

Approve of On the Wire 01 (24 January), Finish on Low Flight, the 21 unmarked frames of Vertical Bangkok, the days without a post (1–3 and 25–31 January; six posts could move there from crowded days, only by the photographer's hand), the address of the page as the first link of the Instagram profile, and whether the bot's app opens in Telegram on the laptop with the X11 command given in the journal.

## 5. Lessons of this session

- A wish about one screen holds for its twin: the months were asked for a calendar, made only in Queue, and had to be asked for again.
- The photographer's selection is the check: do not look through picked frames for reasons not to show them.
- grain is for one person; do not offer accounts or a service for others.
- Dictated messages hold words heard wrong («Рабы» — RAF, «Gray» — grain): read for the sense, ask only when the sense splits.

Skills: `grill:grill` or a plain talk for choosing the next step; `series`, `queue`, `journal` as usual.
