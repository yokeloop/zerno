# zerno

An agent helps a photographer: it brings a camera card into the OmaRAW catalog, makes Instagram posts from the frames the photographer picked, and puts the posts into the publishing queue. The frame, the edit and the rating are the photographer's. The idea and the tool: `README.md`. The steps of a series: `.claude/skills/series/SKILL.md`.

## Rules

- A frame is valued for its art only: light, form, moment, order.
- Horizons are level, verticals are vertical.
- One country per post; a frame never repeats across posts.
- At most one personal frame per post.
- Captions are in English, no emoji.

## What you do yourself

- Run `pnpm zerno import` when the photographer says a card is in, and `pnpm zerno series` when the photographer asks for posts.
- Decide the horizon and the 4:5 crop of every frame the photographer has not cropped or levelled, write the captions, propose the name and the slug of a series.
- Read at any time: `pnpm zerno queue`, `status`, `check <post>`, `publish <post> --dry-run`, `tick --dry-run`, `refresh-token --check`.

## What you do not touch without the photographer's word

- Ratings, flags and colour labels.
- The choice of frames: which frames are picked and which go into a post.
- The photographer's edits: a crop, a levelling, grain or sharpening the photographer set stays as it is.

## Commands

Every command runs from the root of this repository: `pnpm zerno <command>`; the list is `pnpm zerno --help`.

OmaRAW must be closed for `import` and `series`. When `pgrep -x omaraw` prints a process, ask the photographer to close OmaRAW and wait.

The order is `import`, then `series`:

1. `pnpm zerno import [<card>]` copies the new frames of the card into day folders and adds them to the catalog.
2. `pnpm zerno series prepare` lists the picked frames and exports their previews.
3. You write your decisions into `<run>/decisions.json`.
4. `pnpm zerno series build` writes them into the catalog and exports the final frames and a contact sheet per post.
5. You show the photographer the sheets and the captions and wait for the answer.
6. After a yes — `pnpm zerno series keep`. After a no — `pnpm zerno series undo`.

## Putting a post into the queue

Only after the photographer's word, and only for the posts that word names. Per post, in this order:

1. `pnpm zerno upload <post>` — the frames and the caption go to the bucket.
2. `pnpm zerno approve <post>` — draft becomes approved.
3. `pnpm zerno schedule <post> <YYYY-MM-DD>` — approved becomes queued.

The date is the `publish_date` of that post in `series-<first>-<last>.json` in the post folders — the file `keep` wrote and the photographer saw — or a date the photographer names. Never a date of your own.

`pnpm zerno unschedule <post>` takes a post off the queue: queued becomes approved. It also runs only after the photographer's word.

When a command prints `zerno pull first`, run `pnpm zerno pull` and repeat the command. `pull` replaces a local `post.json` with the bucket copy where that copy is newer: the timer writes it after every publication.

## What stays off

- `publish` and `tick` without `--dry-run`, `refresh-token` without `--check`. The dotfiles timer `photo-post-tick.timer` on dirac publishes: once a day at 16:20 Asia/Bangkok it takes the oldest queued post from the bucket. A second publisher would post the same frames twice.
- `new`, `preview`. Draft folders come from `series keep`; these two stay off until the photographer switches publishing over from dotfiles.

No flag and no variable lifts this. Do not work around it with `photo-post` of dotfiles.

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
- `series`: `omaraw`, `magick`, `montage`.
