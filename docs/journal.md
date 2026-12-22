# zerno journal

Newest first. Written by `/journal` (`.claude/skills/journal/SKILL.md`); times are UTC.

## 2026-12-22

### 04:28 UTC — the photographer's edits carried into the RAF, the preview measured against OmaRAW, «язык города» down to 50 frames

**What done:** Carried every edit of the site into the RAF through OmaRAW in two runs (71, then 30 final edits; 0 refused; about 30 s a frame). Measured the site's WebGL preview against OmaRAW's renders of the same edits (`site/calib.html`, `calib.compare`/`calib.edits`): mean error 14.5 of 255 per channel against 31.7 for no preview change, 24 of 71 frames at 10 or less. The preview is about 14 levels brighter than OmaRAW per +1 EV of exposure, darker on dehaze, brighter on texture and vibrance, and lifts big Shadows more; after the final pass, where the photographer raised exposure, the mean over 91 frames is 23.1 at 400 px. A fit of `MODEL` over all 91 applied edits (`calib.fitEdits`) was started and had not finished at this entry. The phone's OwnTracks now posts to `/api/track`: the first two points (Phuket) arrived.
**Frames:** `yazyk-goroda`: 50 picked, 29 rejected, every pick edited and rendered by OmaRAW (versions on the site). Countries of the 50: Thailand 33 (the abandoned market of 2026-12-05 18, Phuket 8, Bangkok 3, Chiang Mai 1, 2026-12-05 street 3), Laos/Vientiane 10, Bali 7; none of them is in a post already (checked against all post folders). 23 frames of 2026-12-05 and 5 of Phuket have no place keyword. `2026-12-20-reservoir`: its edits carried too.
**Posts:** none yet; the queue is empty.
**Code:** `site/src/calib.ts`, `site/scripts/calib-edits.ts`, `CLAUDE.md`.
**Photographer's decisions:** «давай перегенерим прям все превью и… условимся, что мы это всегда делаем» — after every `site apply` the preview is checked against the new renders and refitted (rule in `CLAUDE.md`). «оставил ровно 50, чтобы это влезло в 5 постов».
**Still open:** 5 posts cannot hold 50 frames with one country per post and at most 10 frames a carousel; proposed: 6 posts (Laos 10, Bali 7, Thailand 9+9 market, 8+7 streets), or 5 posts with 47 frames, or Bali padded with 3 Thai frames (breaks the one-country rule, only on the photographer's word). Waiting on the choice and on where the abandoned market of 2026-12-05 is.
**Next:** finish the fit (`calib-edits.ts`, `calib.fitEdits` under `pnpm site:dev`), write the constants and the new error into `site/src/lib/gl/model.ts`, `pnpm zerno site deploy`; then, on the photographer's choice of the post split, `series` for «язык города».
**Commit:** `5a41761`, `fc9ac59`.

## 2026-12-21

### 16:01 UTC — card import, the «язык города» graffiti selection, the review site on fermi and the design of its next version

**What done:** Imported the card. Collected graffiti across the whole archive for a series «язык города»: OpenRouter's Jev router sent frames to the paid Sonnet and was stopped; the free `qwen3-vl-8b` on feynman through LiteLLM sorted them instead (key in `~/.config/litellm/zerno.env`). Built the review site `https://photo.x9b.dev` (fermi, tailnet only, Svelte 5): stage 1 selections, picks and stars; stage 2 edits (turn, horizon, crop, exposure, contrast, saturation) carried into the RAF by `pnpm zerno site apply`; the phone's OwnTracks track is received at `POST /api/track`; a shutter compares the render from the RAF with the camera copy. Then designed the next version of the site on a canvas (`https://claude.ai/artifact/84hDDpBP6DPPDYzxT8bovC`): phone editor with Lightroom's basic sliders, filters, 4:5 crop, presets, versions under a shutter; desktop culling and a Lightroom-like editor with a real RGB histogram and history; lists (library, selection grid, Instagram album); a UI kit whose names become the Svelte components of `site/src/ui`.
**Frames:** 207 new frames, catalog ids 3683–3889; DSCF5159–5162 have an unknown recipe, no calibration made. Places of the import not set yet. Graffiti: qwen marked 125 main, 108 part, 41 background; 210 looked at, selection `yazyk-goroda` on the site with 79 frames after Russia was taken out; the photographer rejected 12 there. Selection `2026-12-20-reservoir`: 10 picks, 5 rejects, 13 edits carried into the RAF with snapshots `site: before the first edit`. Catalog now 3885 frames, 189 rated, 5 picked, 122 rejected.
**Posts:** none; the queue is empty.
**Code:** `src/site/{store,server,client,apply}.ts`, `src/series/picks.ts`, `src/cli.ts`, `site/`, `deploy/site/compose.yml`, `test/site.test.ts`, `CLAUDE.md`, `README.md`, `docs/omaraw-calls.md`, `docs/pipeline.md`.
**Photographer's decisions:** «убери Россию вообще, она не нужна» (for «язык города»); copies on the site only for selections asked for, tailnet only, fermi; carrying edits into the RAF by hand is fine, no timer; stay on the web, no APK; editor sliders must mean what Lightroom's mean; the crop starts at 4:5 vertical; no desktop comparison of two different frames; a preset library filled from the web plus Cyansteel 4000 from «Спектр»; history of versions under a shutter, drawn after Lightroom; lists and a UI kit. «не закрывай Bitwarden… Я сам это сделаю».
**Gotcha worth keeping:** OmaRAW keeps edits in `engine-library.db` next to `catalog.db` — copy both for a trial (in `docs/pipeline.md`). The browser preview is drawn over the camera JPEG, which is darker, less green and less saturated than OmaRAW's base: the next version takes its copies from OmaRAW and draws in WebGL. `ls` is eza in this shell: use `find` for file lists.
**Still open:** Cyansteel 4000 is not in OmaRAW's presets — show «Спектр · Голубой/Синий» to the photographer; frame #1064 is both rejected and 5★ — asked, no answer; places of the 207 imported frames and of 2026-12-05 (Thailand, town unknown); a backup of `site.db` proposed, no answer; 41 background-graffiti frames not looked at.
**Next:** wait for the photographer's word on the canvas; then build in order: the UI kit in `site/src/ui`, the WebGL engine with copies from OmaRAW, the editor with Lightroom's sliders and 4:5 default (new edit schema mapped to OmaRAW modules), versions, filters and presets (`.cube` in WebGL), lists and albums, the PWA.
**Commit:** `2f74836`, `35fc8fc`, `3296b14`, `9925982`, `ba5293b`, and the commit of this entry.

## 2026-12-20

### 12:37 UTC — zerno becomes the photo agent's workspace, with import, cull, queue and journal skills

**What done:** Set up from a dotfiles session on einstein at the photographer's request: «надо что бы оно умело все что можешь ты. работать с каталогом, ставить на публикацию». `CLAUDE.md` now describes a full Claude Code agent: it changes this code and commits straight to `main` (no tickets, no pull requests), drives OmaRAW, uses the pool's neural networks and servers. New skills `import`, `cull`, `queue` and this `journal`; `docs/pipeline.md` carries the lessons of the card pass of 2026-12-02 (Derive `k1hnjr7b`). `pnpm zerno pull` brought the bucket's state of the «Spectrum» posts into the local folders.
**Frames:** none changed. Catalog: 3678 frames, 189 rated, 5 picked, 122 rejected; about 3200 frames never rated; 1608 frames have no place keyword (2025, May–September 2026, part of October, the import of 2026-12-05). Last import 2026-12-05; the newer frames are still on the card.
**Posts:** «Spectrum» (017–032) published in full by 2026-12-11; 14 local `post.json` updated from the bucket; the queue is empty.
**Code:** `CLAUDE.md`, `README.md`, `.claude/skills/{import,cull,queue,journal}/SKILL.md`, `docs/pipeline.md`, `docs/journal.md`.
**Photographer's decisions:** «давай без всяких тикетов доработаем проект зерно… это должен быть полноценный клод агент который будет уметь програмировать и использовать фото приложения и нейросети»; access to the servers is fine. Flags, ratings, the photographer's edits and the word before queueing stay the photographer's. Publishing stays with the dotfiles timer on dirac until the photographer moves it.
**Gotcha worth keeping:** the laptop's `~/.config/photo-post/ig.env` holds an expired copy of the Instagram token (`refresh-token --check` shows −1 day); the publishing copy on dirac is valid until 2027-02-08. `exiftool` is in `/usr/bin/vendor_perl`, on `PATH` only in a login shell.
**Next:** the photographer inserts the new card and closes OmaRAW → skill `import`, then the places of the new frames. After that, the archive place by place with skill `cull`.
**Commit:** `e069ff1`, and the commit of this entry.
