# zerno

A creative experiment by [yokeloop](https://github.com/yokeloop): an agent helps a photographer, and the seed of the idea stays with the artist.

The photographs are published on Instagram: [@helios_m42](https://www.instagram.com/helios_m42/).

## The idea

*Zerno* is Russian for "grain": the grain of film, and the seed a work grows from. The artist chooses the frame, the light, the moment, the colour and the order of frames in a series. The agent takes on the craft around that choice:

- unpacks the camera card and sorts the frames by day and place;
- proposes a selection and explains why one frame is stronger than its neighbour;
- levels the horizon and the verticals, prepares the export for Instagram's format;
- assembles a post: the frames, the caption, the preview sheet;
- puts the post into the publishing queue and checks that it went out.

The agent never changes the artist's edits without the artist's word. Ratings and the choice of frames are the artist's alone.

## Rules

- A frame is valued for its art only: light, form, moment, order.
- Horizons are level, verticals are vertical.
- One country per post; a frame never repeats across posts.
- Street, not a family album: at most one personal frame per post.
- Captions are in English, no emoji.

## Working folder

The repository is cloned into `~/zerno`, the way dotfiles lives in `~/dotfiles`:

```sh
git clone git@github.com:yokeloop/zerno.git ~/zerno
cd ~/zerno && pnpm install
```

An agent session for the photos is started in that folder and reads `CLAUDE.md` there.

## The tool

The tool that prepares and publishes the posts is copied here from dotfiles (`tools/photo-post`, commit `6f3bede`). It prepares posts and puts them into the queue; it does not publish them.

Run it from the root of the repository:

```sh
pnpm install
pnpm zerno <command>
pnpm zerno --help
```

Commands that work:

- `moments push|password|rm|deploy` — family albums for the relatives on the open internet (`https://moments.x9b.dev/<album>`), behind a password: the picks of the selection of that name as full-size JPEG, by days, with one archive of everything;
- `site series|add|replace|texts|queue` — a series for the photographer to compose on the site (order of frames and posts, title, caption, place, up to 5 hashtags, the day, a preview as on Instagram); what they approve there goes into the publishing queue on the approved day with `site queue`;
- `open push` — the photographer's own page (`https://helios-m42.x9b.dev`): every open series whole, from the review site and `~/.local/state/zerno/open.json`;
- `threads draft|list|deploy` — the queue of Threads (tab Threads of the Queue on the review site) and its publisher on dirac;
- `site push|pull|apply|list|rm|deploy` — the review site on fermi (`https://photo.x9b.dev`, behind a login through Telegram, installable on the phone; the commands use `https://grain-agent.x9b.dev`, tailnet only): selections of JPEG copies (OmaRAW's render of each frame's start) out, the photographer's picks, stars and edits (Lightroom's basic controls, filters, crop 4:5) back into the RAF;
- `queue` — approved and queued posts, locally and in the bucket;
- `status [<post>]` — the table of posts or one post;
- `check <post>` — frames, caption and post.json against Instagram's limits;
- `upload <post>` — frames, `caption.txt` and `post.json` to the bucket, for a draft only;
- `approve <post>` — draft → approved, needs a clean check and uploaded urls;
- `schedule <post> <YYYY-MM-DD> [HH:MM]` — approved → queued for that time in Asia/Bangkok, 16:20 when left out;
- `unschedule <post>` — queued → approved;
- `pull` — `post.json` from the bucket into the local folders where the bucket copy is newer;
- `publish <post> --dry-run` — every check of a publish, no containers created;
- `tick --dry-run` — the next post due and its checks, nothing written;
- `refresh-token --check` — days left of the Instagram token.

`upload`, `approve`, `schedule` and `unschedule` write to the bucket, and the agent runs them only after the photographer's word, in the order of `CLAUDE.md`; `pull` is run when one of them answers `zerno pull first`.

Commands that refuse with one line and exit 1:

- `new`, `preview`;
- `publish` and `tick` without `--dry-run`;
- `refresh-token` without `--check`.

What it reads:

- the secrets `~/.config/photo-post/s3.env` and `ig.env` (`PHOTO_POST_CONFIG` overrides the folder);
- the post folders `~/Pictures/export/instagram` (`PHOTO_POST_ROOT`);
- the bucket prefix `posts` (`PHOTO_POST_PREFIX`);
- `PHOTO_POST_HOST` and `PHOTO_POST_MAX_WIDTH`, as in `pnpm zerno --help`.

Publishing runs from the dotfiles timer `photo-post-tick.timer` on dirac, which looks at the queue every ten minutes and publishes one post a run once its time has come; a day may hold several. The series "Spectrum" was published in full by 2026-12-11. Switching publishing over to zerno is the artist's decision.

### Card import

`pnpm zerno import [<card>]` brings a Fuji card into the OmaRAW catalog. It relinks the day folders that were moved inside the RAW root, copies the new RAF files of the card into `<RAW root>/<YYYY-MM-DD>/` with `raw-sync`, adds them to the catalog, puts them into the album `Import <date> — Fuji card` and into the day albums `<YYYY-MM-DD>` under `<YYYY-MM>` under «По дням», and adds the keyword `import-<date>`. A second run on the same card prints one line and changes nothing.

OmaRAW must be closed: the command stops with one line when a window is open. Before the first change it backs the catalog up into `backups/` beside it and prints the path.

Frames nobody edited get the start values of a known recipe, the Develop values that make a frame open the way the camera rendered it:

- Classic Chrome (Color Chrome Strong, Color Chrome FX Blue Weak, white balance Red +0, Blue +40, no D-Range Priority): `exposure.compensate_exposure_bias` 0, `sigmoid.middle_grey_contrast` 1.8, `colorbalancergb.chroma_global` −0.22;
- Classic Negative with saturation +2 and D-Range Priority Strong: `exposure.compensate_exposure_bias` 0, `exposure.exposure` 3.0, `sigmoid.middle_grey_contrast` 1.3, `colorbalancergb.chroma_global` 0.25.

A day folder that already holds a file the catalog does not have, one left out by hand, stops the run before anything is added, with a line naming the file: OmaRAW imports a whole folder.

Another recipe is named in the output with its frames, and those frames are left with no edit. Places are not set: the agent sets them after the import. Flags, ratings and labels stay the artist's.

The variables: `ZERNO_CATALOG` (the catalog, `~/.local/share/omaraw/catalog.db`), `RAW_SYNC_DEST` (the RAW root, `~/Pictures/RAW`), `ZERNO_STATE` (the folder of the state file of an unfinished run, `~/.local/state/zerno`). The calls of the OmaRAW command line zerno relies on are in `docs/omaraw-calls.md`.

### Post series

`pnpm zerno series` makes posts of 10 frames from the frames the photographer picked in OmaRAW, in capture order, in four subcommands. `prepare` lists the picks, splits them into posts, exports a preview of each frame and writes `decisions.json` into the run folder `<post root>/_series/<YYYYMMDD-HHMM>/`. Between `prepare` and `build` the agent looks at the previews and writes into `decisions.json` a horizon angle, a 4:5 crop and an English caption per frame, and the name and slug of the series. `build` writes the horizon, the crop, grain and sharpening into the catalog after a snapshot of each frame, exports the final 1440×1800 frames and a contact sheet per post. The photographer's own crop, levelling, grain and sharpening are left as they were, and the build names those frames.

Nothing is kept before the photographer's yes. After a no, `undo` returns every frame the build changed to its state before the build. After a yes, `keep` builds local draft folders `NNN-<slug>-NN` with the frames, `caption.txt` and `post.json`, and the file `series-<first>-<last>.json` with one publishing date per post; `keep` uploads, approves and schedules nothing; the agent runs `upload`, `approve` and `schedule` per post after the photographer's word, with the dates of that file or the dates the photographer names. The variables: `ZERNO_CATALOG` (the catalog) and `PHOTO_POST_ROOT` (the post folders and the run folders). OmaRAW must be closed; flags, ratings and labels are never set.

## Status

The card import (`pnpm zerno import`), the post series (`pnpm zerno series`) and the queue commands work; the dotfiles timer publishes. The agent works here as a full Claude Code session: it changes this code, drives OmaRAW and the neural networks of the pool, and commits straight to `main`. Its rules and skills: `CLAUDE.md`, `.claude/skills/` (`import`, `cull`, `series`, `queue`, `journal`); the record of the work: `docs/journal.md`; what was learned about OmaRAW: `docs/pipeline.md`.
