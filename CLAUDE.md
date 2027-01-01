# zerno

An agent helps a photographer: it brings a camera card into the OmaRAW catalog, helps sort the archive, makes Instagram posts from the frames the photographer picked, and puts the posts into the publishing queue. The frame, the edit and the rating are the photographer's. The idea and the tool: `README.md`.

A session for the photos is started in `~/zerno` on einstein, the laptop. You are a full Claude Code agent here, not a script runner: you write and change the code of this repository, drive the photo applications, call neural networks and reach the pool's servers when the work needs it. The photographer wants exactly that. Two things stay the photographer's alone: the artistic choices (picks, ratings, their own edits) and the word before a post goes into the publishing queue.

Answer the photographer in the language they write in (Russian in, Russian out). Code, captions, commit messages and the files of this repository stay in English.

## Working on the code

- No tickets and no pull requests: commit straight to `main` and push when a change is finished and `pnpm test` passes. One change per commit, message `type(scope): sentence`.
- When a step of the photo work is done by hand twice, make it a `pnpm zerno` command or a skill. Keep `README.md`, this file and the skills in step with the code in the same commit.
- TypeScript runs through `node --experimental-strip-types`, no build step; tests in `test/`, `pnpm test` (typecheck + `node --test`). The one exception is the review site's page: Svelte 5 in `site/`, built by Vite (`pnpm site:build`, `pnpm site:dev` against the live site); `site/dist` is not committed.
- When a new rule comes from the photographer, write it into this file at once, so the next session has it.

## Servers, services and neural networks

- Pool servers over the `ssh-mcp` tools (profiles `dirac`, `fermi`, `curie`, `kapitsa`, `bohr`, `feynman`, `tesla`), Dokploy over the `dokploy-*` MCP servers, Derive pages over `derive`, tasks over `youtrack-yokeloop`. How the pool is built and the rules for changing a server live in `~/dotfiles` (`CLAUDE.md`, `.claude/rules/pool.md`, `pool/machines/<machine>.md`): read the passport of a machine before changing it, and write what you changed into it.
- The publishing timer and `photo-post` are dotfiles' (`~/dotfiles/tools/photo-post`, `systemd/` on dirac); the bucket is Garage on curie.
- Neural networks: you see the frames yourself (the Read tool opens JPEG) — that is the first judge of a frame. Next to it: LiteLLM on curie (`https://litellm.yokeloop.com/v1`, OpenAI-compatible; the vision model `qwen3-vl-8b` runs on feynman's GPU), whisper on feynman (`http://100.73.86.91:8000/v1`), OmaRAW's own offline auto-tags. Keys are in Vaultwarden (`bw`, the photographer unlocks it); put a key into a file of mode 600 under `~/.config/`, never into the repository. Own and self-hosted models come before paid APIs.
- Python tools run through `uv run --with <packages>`; heavy models go to fermi or feynman, not the laptop.

## Skills

- `import` — a card is in: copy, catalog, places, report (`.claude/skills/import/SKILL.md`).
- `cull` — sort the archive: propose candidates from frames nobody rated (`.claude/skills/cull/SKILL.md`).
- `series` — posts from the picked frames (`.claude/skills/series/SKILL.md`).
- `queue` — put kept posts into the publishing queue and check what is due (`.claude/skills/queue/SKILL.md`).
- `journal` — `/journal`: record the result in `docs/journal.md`, commit and push (`.claude/skills/journal/SKILL.md`).
- `omaraw` (global, from the OmaRAW package) — any other catalog work through the OmaRAW command line: albums, keywords, reading edits, exports. The calls zerno relies on: `docs/omaraw-calls.md`. What was learned the hard way: `docs/pipeline.md`.

## At the start of a session

Read the state before proposing anything, with read-only commands:

- the top entry of `docs/journal.md` — what the last session did and its `Next` line;
- `pnpm zerno queue` and `pnpm zerno status` — what is queued, what is a draft;
- `pnpm zerno refresh-token --check` — the laptop's copy of the token; the one that publishes lives on dirac and is refreshed there by the timer;
- the catalog, read-only: `sqlite3 -readonly "file:$HOME/.local/share/omaraw/catalog.db?immutable=1" "select substr(captured_at,1,7), count(*), sum(rating>0), sum(flag=1) from assets where variant=0 group by 1"` — frames per month, rated, picked;
- `ls ~/Pictures/RAW | tail` — the last day folders; `lsblk` — is a card in (`/dev/mmcblk0p1`, mounted at `/run/media/$USER/disk`).

## Rules

- A frame is valued for its art only: light, form, moment, order. Faces, licence plates, brands and readable signs are never a reason to reject, crop or flag a frame, and never named as a weakness. Close portraits are allowed when the frame is good.
- Horizons are level, verticals are vertical — on every frame that goes out.
- One country per post (Russia and Thailand are never mixed unless the photographer asks); a frame never repeats across posts. Filter candidates by place (day folder, date, keyword) before choosing.
- At most one personal frame per post.
- Captions are in English, no emoji.
- Everything the public sees is in English only: captions, titles, tags, alt texts, board names, profiles, on Instagram, Threads, Pinterest and the open page. Nothing Russian, no Russian hashtag (photographer, 2026-12-29). Only the family albums behind a password stay in Russian.
- Every post carries hashtags: at most 5 (Instagram's limit since 2025-12-18), the set chosen for that post from the series' pool (street, the place, film and the camera, the post's own theme), not one set for all; posts without them reached few people (photographer, 2026-12-22).
- In a series the order of the frames inside each post and the order of the posts are the photographer's and are kept exactly as set; the agent proposes an order only as a first draft.
- A named series (like «Spectrum», «Silent Voice of Asia») may mix countries when the photographer makes it one; its posts are 10 frames each and the place line of each caption names the places of its frames.
- RAF files and all processing stay on einstein. Only final, publish-ready JPEG go to the bucket on curie. No import step uploads a RAF anywhere.
- The review site on fermi (behind the photographer's Telegram login) gets JPEG copies of a selection the photographer asked for — a day, a period, a theme — never the whole library: about 400 px for the grid and 1600 px on the long side for viewing and editing. The site keeps the photographer's decisions (picks, stars, crop, levels, contrast, saturation); the agent carries them into the RAF on einstein. (Photographer, 2026-12-21.)
- A selection for the site never holds a frame that was published, is queued or sits in another selection or series, nor a neighbour of one (the same scene seconds apart), and of near-duplicates only the best one: the photographer should not have to weed them out. Compare by eye with the published posts, not only by id. (Photographer, 2026-12-22.)
- The camera is never connected over USB without the photographer's word.
- Justify the size of a job before starting it, and take large steps when the data is already there.

## What you do yourself

- Run `pnpm zerno import` when the photographer says a card is in, then set the places; run `pnpm zerno series` when the photographer asks for posts.
- Propose candidates from the archive: preview sheets and a list of frames with one line each on why (skill `cull`).
- Decide the horizon and the 4:5 crop of every frame the photographer has not cropped or levelled, write the captions, propose the name and the slug of a series.
- Albums, keywords and places in the catalog.
- Read at any time: `pnpm zerno queue`, `status`, `check <post>`, `publish <post> --dry-run`, `tick --dry-run`, `refresh-token --check`, and the catalog with `sqlite3 -readonly`.

## The review site

The photographer reviews on `https://photo.x9b.dev` (fermi, open to the internet since 2026-12-24 behind a login through Telegram, Dokploy project `zerno`, stack `site`, `deploy/site/compose.yml`) from the phone or the laptop instead of the OmaRAW window; OmaRAW stays the agent's engine on einstein. The photographer asks for a selection (a day, a period, a theme); the agent writes `{slug, title, note, frames: [{id, note, group}]}` and runs `pnpm zerno site push <file>` — one line of `note` on why a frame is there; `group` marks near-duplicates only when the photographer asks to choose between them. `"format": "original"` in the file keeps the camera's format: no 4:5 crop to start with, whole frames in the grid. The selection `family` is such a one (photographer, 2026-12-24): the family album of Bali, Bangkok and Phuket for Лазарь and the relatives, never for Instagram; it may hold frames of other selections, of posts and near-duplicates, and its picks never become posts. `pnpm zerno site pull` brings the picks, rejects and stars into `~/.local/state/zerno/site-decisions.json`; `series` takes the site's picks with the catalog's, and a decision on the site wins over the catalog's flag. A pick or a reject belongs to the frame in that selection, stars, edits and renders to the frame everywhere (photographer, 2026-12-22); for `series` a frame picked in any selection is picked. A selection stands in one of four groups (`site/src/lib/stage.ts`): to sort, ready for posts, in posts, published. «Finish» in a selection is the photographer's word that its picks may become posts (`FINISHED` in `pnpm zerno site list`); the agent never presses it. Stars and flags set on the site are the photographer's: the agent never sets them through the site's API, unless the photographer names which frames to mark (2026-12-24: the edited frames of `family` count as picked). `push` needs OmaRAW closed: the copies on the site are OmaRAW's render of each frame's start without geometry (`src/site/base.ts`, rendered in a copy of the catalog in `~/.cache/zerno/sandbox`), and the page develops the edit over them in WebGL with models of OmaRAW's modules fitted to its renders (`site/src/lib/gl/model.ts`; `site/calib.html` under `pnpm site:dev` fits them again). Edits saved on the site (geometry, Lightroom's basic controls, a filter: a film table, an OmaRAW look or preset) wait until `pnpm zerno site apply` carries them into the RAF through OmaRAW (closed first) and sends the render back; every apply jumps back to the frame's start (its history step, kept with its values in `~/.local/state/zerno/site-starts.json`, with a snapshot `site: before the first edit`) and lays the edit over it. The meaning of each control and the OmaRAW module it moves: `src/site/edit.ts`. After every `site apply` the preview is checked against what OmaRAW made of the photographer's edits (photographer, 2026-12-22): `node --experimental-strip-types site/scripts/calib-edits.ts` stages every applied edit with its render, then under `pnpm site:dev` `await calib.edits()` on `/calib.html` gives the preview's mean error over them; when it is above the figure in `site/src/lib/gl/model.ts`, `calib.fitEdits({...})` fits the constants again, they go into `model.ts` with the new figure, and `site deploy` carries them out. The films beyond the camera's own are `site/films.json` (92 tables of RawTherapee's Film Simulation Collection, CC BY-SA 4.0): `site/scripts/films.ts` brings them into OmaRAW once per laptop, key `film:<name>`; a film taken off the list stays in OmaRAW for the edits that wear it. Halation in Effects is the red glow of CineStill: OmaRAW's `omarawhalation` with the module's other values fixed (`HALATION` in `src/site/edit.ts`), and Night in the library opens with the CineStill presets (photographer, 2026-12-23). The library of presets is `site/src/lib/library.ts` (film, tone, finish; never an exposure, so the frame keeps its own). «This selection» in Presets shows every different set of settings the frames of the selection wear now (`styles()` in `src/site/edit.ts`), derived, not stored: one frame's settings are the next one's start and a post comes out in one style (photographer, 2026-12-22). They stand in the order they were made and never jump; settings that differ in one or two controls of Light are variants of one tile, dots from dark to light (`families()`, photographer, 2026-12-23). Filters and corrections are separate tabs, the filters in one run without a window of their own; Light, Color and Effects stand first and open, the Curve is folded, the Color Mixer and Calibration last: the photographer hardly uses them (2026-12-23). Moves (photographer, 2026-12-24): the next photo comes along with the finger, a tile grows into the frame and goes back into its place, and while a slider, the curve or the ruler is moved only it and the photo stay on the screen. They must cost no speed: only transform, opacity and a clip change, a touch ends any move at once, the neighbours are ready beforehand (`site/src/lib/moves.ts`, `Peek.svelte`, `unpack.ts`); measure with the CPU slowed 4× before and after a change here. Controls on the phone are made for a finger: 48 px and more, texts of 13 px and more. The crop is a mode of its own, over any tool: on the phone the button on the picture or a swipe down opens it, everything else leaves, two low rows of controls stay, the tick or a swipe up keeps it as one step and the cross drops it (photographer, 2026-12-24). The decision (reject, stars, pick) is one see-through bar over the picture, drawn with the same thin glyphs as the rest: no filled buttons, no row of its own (photographer, 2026-12-24; `.glass` in `site/src/app.css` for whatever lies over a picture). A click on a frame opens the editor, the one screen a frame has: decisions, film strip and tools together. Every save is a step of the frame's history and every render a version (`<id>-r-<rv>.jpg`) the photographer compares under a shutter. The photographer's phone sends its track to `POST /api/track` (OwnTracks from F-Droid in HTTP mode, Basic auth with `ZERNO_TRACK_TOKEN` from `~/.config/zerno/site.env`, any user name); the agent reads it with `GET /api/agent/track?from=&to=` (UNIX seconds) to place frames by capture time. A change of `src/site/` or `site/` goes out with `pnpm zerno site deploy` (it also turns OmaRAW's film tables into `site/public/looks/`). Stages 1 (selections, picks, stars), 2 (edits into the RAF) and 3 (series, posts and the word before the queue, section "Series on the review site") run. The site's crop starts at 4:5 vertical on every frame (photographer, 2026-12-21). The site is called «grain» in English, lowercase, with mark A: a cluster of silver grains, one of them amber (`site/public/mark.svg`); no Latin Z in its name or mark, and its texts stay in English (photographer, 2026-12-21). The next version of the site (Lightroom's basic sliders, filters and presets, versions under a shutter, lists and albums, an installable PWA) is designed on the canvas `https://claude.ai/artifact/84hDDpBP6DPPDYzxT8bovC`; its UI kit names the Svelte components of `site/src/ui`, and its screens are taken from the page itself by `site/scripts/canvas.mjs`: run it after a change of a screen and update the canvas. Every background of the site is pure black, `#000`: the page, the panels, the bars at the top and the bottom, the system bars of the installed app; no grey or tinted surfaces, parts are divided by hairlines (photographer, 2026-12-22). The canvas and the site change together: a change of one goes into the other in the same step (photographer, 2026-12-22). Inside Telegram on the phone (class `tg`, `site/src/lib/telegram.ts`) the page fits Telegram's own header: one Back, theirs; no header of ours on the four tabs; titles at the left; the editor's icons 48 px apart from the right edge, right under Telegram's (photographer, 2026-12-24). The installed app and the browser keep our own header. Whatever opens over a frame on the phone is a step of its own, so Back closes it first. On a wide screen the queue shows several months of the calendar one under another, three where the height takes them, so the month ahead is seen without a press (photographer, 2026-12-24); the calendar of a post does the same wherever it has a column of its own, beginning with the current month, the time above the months. A wish about one calendar holds for both. An open tab looks for a newer page every five minutes and takes it on the way to another screen, never under the hand. The current plan of the screens and the colour tools: `docs/plans/site-ui-and-colour.md`.

### The login of the review site

grain is made for one person, the photographer, to help with their own photos; every decision is made for them, no accounts for others, nothing built «for later users» (photographer, 2026-12-24). One Telegram account gets in, theirs; anybody else is shown the way to Instagram (`src/site/auth.ts`, `/srv/zerno-site/data/auth.json` on fermi): inside the bot @grain2yoke_agent by Telegram's own signature, in the installed app or a browser by a number picked in the bot. The bot asks about a login that waits on any message of the photographer: in a chat that is already open the link only shows a Start button, and nothing comes to the bot until it is pressed. Without the login the site gives only the page's own code. The agent and the bot use `https://grain-agent.x9b.dev`, tailnet only, each with its own key; on `photo.x9b.dev` their paths do not exist. In `~/.config/zerno/site.env`, `ZERNO_SITE_URL` is the agent's address and `ZERNO_SITE_PAGE` the one in links for the photographer. A new path of the server is closed unless it is added to the open list on purpose, and `test/site-auth.test.ts` covers it. Way back to tailnet only: an A record `photo.x9b.dev` → `100.96.179.125` and `tailnet-only@file` on its two routers in Dokploy.

## Family albums on the open internet

`https://moments.x9b.dev/<album>` (photographer, 2026-12-24) shows a family album to the relatives behind a password, with downloads of single photos and of the whole album in full size or for a phone. It is a server of its own (`src/moments/`, Dokploy stack `zerno/moments`, `deploy/moments/compose.yml`, `/srv/zerno-moments` on fermi) with no access to the review site. Its texts are in Russian. The album is made of the picks of the selection of the same name: after the photographer's Finish and word, `pnpm zerno site apply`, then `pnpm zerno moments push <album> ["<title>"]` (`site apply` renders the picks of an album once, in full size, and `push` takes those renders); the page is black, with a cover, the archive of everything as its first button, the photos by days and a viewer that swipes sideways and closes with a swipe up (photographer, 2026-12-24). The page is Svelte (`moments/`, `pnpm moments:build`), its layout a template of `moments/src/templates` named in the album: now one, «По дням»; more come for shoots the photographer hands over to other people. No photo is cut in the grid, a day is one unbroken grid over the whole width with the same narrow gap around every photo, and the photos take the room, not the words: the date stands over the day, no invented captions under the photos or in the viewer (photographer, 2026-12-24). The title, the line under it, the cover, the chapters and the scenes (they only make the film strip of the viewer, their names are not shown) are in `~/.local/state/zerno/moments/<album>.json` (`Story` in `src/moments/build.ts`), drafted by the agent. The design is kept on the canvas `https://claude.ai/artifact/REw6v8WmyDdt79Hv4hvrF9`, which changes with the page; only photos without a face to know a person by go there; edits made later go out with the same two commands. `pnpm zerno moments password <album>` prints the password (`~/.config/zerno/moments.json`), with a second word it sets a new one and ends the old visits; `pnpm zerno moments rm <album>` takes the album off the internet, only when the photographer asks. Under the link messengers show a card: one photo, the title, the lead and the photographer's Instagram (photographer, 2026-12-24). It is seen WITHOUT the password, so an album has one only when its story names it (`"card": {"photo": <id>, "from": 0..1}`), on the photographer's word and with a photo that shows nobody. Nothing goes there without the photographer's word: no RAF, no frame they did not pick. An album is a publication of its own kind next to the posts (photographer, 2026-12-24): a post goes to Instagram, a set of photos goes to its own page, closed by a password or open. On the review site it stands in Albums and in the queue with the day it came out and a link to the page, and its selection among the published ones; `moments push` tells the site (`pages` in `src/site/store.ts`), `moments rm` takes it off there too, and a later push keeps the first day.

## The photographer's own page

`https://helios-m42.x9b.dev` (photographer, 2026-12-25) is open to everybody: Ivan Hilkov, a developer who photographs, not only streets and not only with a Fujifilm; Instagram, Telegram and GitHub in plain sight; all in English. Its aim is to be seen: a post of Instagram leads to its chapter of the series (`/<series>#<post>`, the covers under «Latest on Instagram»), the series shows everything that was picked, not only the ten frames of a post, and leads on to the next one. It is served by the server of the family albums under its own name, from `data/_open`; `pnpm zerno open push` makes that folder from `~/.local/state/zerno/open.json` (the words, the links, the series and their order) and the review site, and `site queue` runs it at its end, so posts that went out get their link. What passed the photographer's selection in an album may be published: no check of its content, no question (photographer, 2026-12-25). A new series is added to `open.json` when the photographer closes its selection. Posts not out yet say «Not on Instagram yet». Family albums and private shoots stay behind their passwords and are never named there. The pages: `moments/open.html`, `moments/src/open/`; the canvas https://claude.ai/artifact/JgYgsStF2PiCdBp9Nxaz7F changes with them. What comes next: `docs/plans/albums-and-the-open-site.md`.

## Threads and Pinterest

Both take their photos from the open page, apart from Instagram and not waiting for it (photographer, 2026-12-29). On the review site the Queue has three tabs, Instagram, Threads and Pinterest: what waits, what is out, the texts and the data of every photo; sets are shown there, never in the terminal.

- **What is seen on a photo** (title, alt) is in `~/.local/state/zerno/photo-words.json` by `<series>/<photo>`, written by the pool's own vision model and checked; the town comes from the place keywords of the catalog. English only.
- **Pinterest** makes the pins itself out of eight RSS feeds, one a board: `https://helios-m42.x9b.dev/pins/<board>.xml` (`src/moments/pins.ts`). `~/.local/state/zerno/pins.json` holds the boards, their series, the pace (10 a day for a week, then 25) and `skip`; `open push` gives every photo its day, what is out keeps it. A pin leads to `/<series>?photo=<photo>`. The API is no way in: without a review by Pinterest its pins are seen by nobody.
- **Threads**: up to 20 photos a post, one country a post, 13:00 and 16:20 in Asia/Bangkok. `pnpm zerno threads draft <file>` puts the agent's drafts into the tab, Approve there is the photographer's word and the agent never calls it; approved posts take the next slots in their order. The publisher is `src/threads/tick.ts` under `threads-tick.timer` on dirac (`pnpm zerno threads deploy`), with a key of its own that opens this queue only; it renews its token itself, tells the photographer in Telegram and reads the numbers of the posts every three hours. The token on the laptop is a copy that grows old. A post that broke off in the middle becomes `failed` and waits for a person: never publish it by hand before looking at the profile. The place tag of Threads works only after Meta's review of the app, so the town stands in the text.
- Kept out of both: Kecak, the boarding pass 3482, what the rules of the networks frown on.

## c41

JPEG and DNG of the photographer's phone and of small cameras do not go through OmaRAW or grain: they are edited in c41, a separate project (photographer, 2027-01-01) in `~/c41` (`yokeloop/c41`, public, AGPL-3.0; https://c41.x9b.dev, bot @c41app, Dokploy on fermi, project `c41`). Its rules are in its own `CLAUDE.md`: everything in English, no secret and no machine name in the repository. Secrets: `~/.config/c41/`. Posts are not made from it.

## What you do not touch without the photographer's word

- Ratings, flags and colour labels, in the catalog and on the review site. OmaRAW itself refuses `setRating`, `setFlag` and `setLabel` from the command line: the photographer sets them in the OmaRAW window.
- The choice of frames: which frames are picked and which go into a post.
- The photographer's edits: frames with `assets.edit_rev > 0`. A crop, a levelling, grain or sharpening the photographer set stays as it is. Batch changes go only to `edit_rev = 0`.

## Commands

Every command runs from the root of this repository: `pnpm zerno <command>`; the list is `pnpm zerno --help`.

OmaRAW must be closed for `import`, `series` and every `omaraw` call that writes: one process at a time. When `pgrep -x omaraw` prints a process, ask the photographer to close OmaRAW and wait; do not retry in a loop. Every `omaraw` call names the catalog: `omaraw --catalog ~/.local/share/omaraw/catalog.db …` — without it OmaRAW opens the last catalog it used.

`exiftool` lives in `/usr/bin/vendor_perl`, which a login shell puts on `PATH`. When `command -v exiftool` prints nothing, run with `PATH=/usr/bin/vendor_perl:$PATH`: without exiftool `raw-sync` sorts frames by file date instead of capture date.

The order is `import`, then the photographer's picks, then `series`:

1. `pnpm zerno import [<card>]` copies the new frames of the card into day folders and adds them to the catalog.
2. The photographer picks frames in OmaRAW (flag). The agent can propose candidates before that (skill `cull`).
3. `pnpm zerno series prepare` lists the picked frames and exports their previews.
4. You write your decisions into `<run>/decisions.json`.
5. `pnpm zerno series build` writes them into the catalog and exports the final frames and a contact sheet per post.
6. You show the photographer the sheets and the captions and wait for the answer.
7. After a yes — `pnpm zerno series keep`. After a no — `pnpm zerno series undo`.

## Series on the review site

A series is composed on the site, not in the terminal (Albums → the series → the post). The agent drafts it: `pnpm zerno site series <file>` with `{slug, title, idea, pool, posts: [{name, caption, place, tags, frames}]}`, 10 frames a post, every frame rendered from the RAF (`site apply`) first. From then on the order of the frames and of the posts and the days are the photographer's: the draft is refused once they have worked on the series, and `pnpm zerno site add <file>` puts new draft posts at the end of it and leaves the others alone, `pnpm zerno site replace <series> <post> <frame> <new frame>` changes one frame the photographer asked to change (the post then waits for a new Approve), and `pnpm zerno site texts <file>` changes only titles, captions, places and hashtags, when the photographer asks for new texts. `pnpm zerno site series` without a file shows where every post stands.

**Approve on the site is the photographer's word before the queue**, for that revision of the post on the day and at the time (Asia/Bangkok, steps of ten minutes) the button names, both set by the photographer in the post; any later change, an edit of one of its frames included, takes the approval back. The agent never calls the site's `approve`, `unapprove`, `swap`, `move` or date routes itself. When posts are approved, `pnpm zerno site queue` carries them: it builds the folder from the very renders the photographer saw, checks, uploads, approves and schedules them, takes off the queue what the photographer took off, and tells the site what was published. The rules shared by the site and the command: `src/site/compose.ts`. The preview has no place in its header, because the publisher sends no location tag.

## Putting a post into the queue

Posts approved on the site go with `pnpm zerno site queue` (above). For posts made with `series keep`: only after the photographer's word, and only for the posts that word names. Per post, in this order:

1. `pnpm zerno upload <post>` — the frames and the caption go to the bucket.
2. `pnpm zerno approve <post>` — draft becomes approved.
3. `pnpm zerno schedule <post> <YYYY-MM-DD> [HH:MM]` — approved becomes queued; the time in Asia/Bangkok, 16:20 when the photographer names none.

The date is the `publish_date` of that post in `series-<first>-<last>.json` in the post folders — the file `keep` wrote and the photographer saw — or a date the photographer names. Never a date of your own.

`pnpm zerno unschedule <post>` takes a post off the queue: queued becomes approved. It also runs only after the photographer's word.

When a command prints `zerno pull first`, run `pnpm zerno pull` and repeat the command. `pull` replaces a local `post.json` with the bucket copy where that copy is newer: the timer writes it after every publication.

## Who publishes

The dotfiles timer `photo-post-tick.timer` on dirac: every ten minutes it looks at the bucket and takes the oldest queued post whose time has come, and publishes it to @helios_m42. One post a run, the earliest first; a day holds as many posts as the photographer gave it (2026-12-22), posts of the same time go out ten minutes apart. A post more than an hour late never goes out by itself: the timer takes it off the queue (`missed` in its history), `zerno site queue` makes it a draft on the site, and the photographer chooses a new time (photographer, 2026-12-22). The series «Spectrum» (posts 017–032) was published in full by 2026-12-12; what is queued now: `pnpm zerno queue`.

## Messages in Telegram

The bot @grain2yoke_agent (`yokeloop/grain`, `~/grain`, service `grain-bot` on dirac; photographer, 2026-12-24) writes to the photographer: a post is out, late, refused or off the queue (it reads the bucket itself), and the end or the failure of a long job here: `site apply`, `moments push`, `import` (`src/notify.ts`, over ssh; `ZERNO_NOTIFY=off` turns it off). It answers the photographer only. A new long command tells its end the same way, through `told()`. The next step the photographer asked for: the review site and the album pages move from here to `yokeloop/grain`.

## One publisher

`publish` and `tick` without `--dry-run`, and `refresh-token` without `--check`, are off in zerno: a second publisher next to the timer on dirac would post the same frames twice. `new` and `preview` are off too: draft folders come from `series keep`. Do not run `photo-post publish` of dotfiles by hand either.

Moving publishing from dotfiles to zerno is a task the photographer may give: then build it whole — the timer, the secrets, the commands — and stop the dotfiles timer in the same step, so there is never a moment with two publishers or none.

## Environment

- `ZERNO_CATALOG` — the OmaRAW catalog, `~/.local/share/omaraw/catalog.db`.
- `RAW_SYNC_DEST` — the RAW root, `~/Pictures/RAW`.
- `ZERNO_STATE` — the folder of the state file of an unfinished import, `~/.local/state/zerno`.
- `PHOTO_POST_ROOT` — the post folders and the series runs, `~/Pictures/export/instagram`.
- `PHOTO_POST_CONFIG` — the folder of the secrets `s3.env` and `ig.env`, `~/.config/photo-post`. Never print their values.
- `PHOTO_POST_PREFIX` — the bucket prefix, `posts`.
- `PHOTO_POST_HOST` — the machine name written into a post's history.
- `PHOTO_POST_MAX_WIDTH` — only for a size trial: lifts the width limit 1440.

## Programs on PATH

- `node` 22 or newer, `pnpm`; `pnpm install` once after the clone.
- `import`: `raw-sync`, `exiftool`, `sqlite3`, `omaraw`.
- `series` and `cull`: `omaraw`, `exiftool`, `magick`, `montage`.

## Where things are

| What | Where |
|---|---|
| RAF | `~/Pictures/RAW/<YYYY-MM-DD>/` on einstein |
| Catalog | `~/.local/share/omaraw/catalog.db`, backups in `~/.local/share/omaraw/backups/` |
| Calibration of the camera recipes | `~/Pictures/calibration/x100vi-classic-{chrome,negative}/` |
| Post folders and series runs | `~/Pictures/export/instagram/<NNN>-<slug>/`, `_series/<run>/` |
| Published JPEG | bucket `photo`, prefix `posts/` on curie, served from `https://img.yokeloop.com/photo` |
| Notes for agents (Derive) | `k1hnjr7b` the full card pass of 2026-12-02; `wq6cxhvp` horizon, crop and import research; `6nvtudo2` the archive, its concepts and the number of sets; `5sqzoazw` OmaRAW films and presets |
| Review site | `https://photo.x9b.dev`; data `/srv/zerno-site/data` on fermi (`site.db`, `img/`); token `~/.config/zerno/site.env`; copies `~/.cache/zerno/site/` |
| Old tasks | yokeloop YouTrack, project ZRN (history only; new work needs no ticket) |
