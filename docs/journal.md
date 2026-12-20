# zerno journal

Newest first. Written by `/journal` (`.claude/skills/journal/SKILL.md`); times are UTC.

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
