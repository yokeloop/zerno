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

## The tool

The tool that prepares and publishes the posts is copied here from dotfiles (`tools/photo-post`, commit `6f3bede`) and is read-only for now.

Run it from the root of the repository:

```sh
pnpm install
pnpm zerno <command>
pnpm zerno --help
```

Commands that work:

- `queue` — approved and queued posts, locally and in the bucket;
- `status [<post>]` — the table of posts or one post;
- `check <post>` — frames, caption and post.json against Instagram's limits;
- `publish <post> --dry-run` — every check of a publish, no containers created;
- `tick --dry-run` — the next post due and its checks, nothing written;
- `refresh-token --check` — days left of the Instagram token.

Commands that refuse with the read-only line and exit 1:

- `new`, `upload`, `preview`, `approve`, `schedule`, `unschedule`, `pull`;
- `publish` and `tick` without `--dry-run`;
- `refresh-token` without `--check`.

What it reads:

- the secrets `~/.config/photo-post/s3.env` and `ig.env` (`PHOTO_POST_CONFIG` overrides the folder);
- the post folders `~/Pictures/export/instagram` (`PHOTO_POST_ROOT`);
- the bucket prefix `posts` (`PHOTO_POST_PREFIX`);
- `PHOTO_POST_HOST` and `PHOTO_POST_MAX_WIDTH`, as in `pnpm zerno --help`.

Publishing runs today from the dotfiles timer `photo-post-tick.timer` on dirac, daily at 16:20 Bangkok time, until the series "Spectrum" ends on 2026-12-11. Switching publishing over to zerno after that is the artist's decision and a separate task.

## Status

The project has just been set up. The series "Spectrum" is still published the old way, and nothing is published from here until it ends. The publishing code is here, read-only (see The tool); the processing rules move here as a separate task.

Tasks live in yokeloop's YouTrack, project ZRN.
