---
name: series
description: Make Instagram post series from the frames the photographer picked in OmaRAW — use when the photographer asks for posts from the picked frames. Runs pnpm zerno series prepare, decides the horizon, the crop and the caption of every frame, builds, and keeps or undoes after the photographer's answer.
---

# Post series from the picked frames

Frames picked and edited on the review site become a series there: draft it with `pnpm zerno site series <file>` and let the photographer compose and approve it on the site (`CLAUDE.md`, "Series on the review site"). Look at every frame first; keep one light together where the days differ, give each post its own set of at most 5 hashtags, and leave the order to the photographer afterwards. The steps below are for frames picked in OmaRAW.

The script cannot choose a horizon or a crop by eye: you do, between `prepare` and `build`. Every command runs from the root of the zerno repository.

1. When `pgrep -x omaraw` prints a process, ask the photographer to close OmaRAW and wait. Run `pnpm zerno series prepare`. When it prints `no frame picked: nothing to do`, stop and tell the photographer that line.
2. Open every file of `<run>/preview/` with the Read tool. Per frame decide `rotation`: find a line that must be level or upright — the sea horizon, a floor line, a door frame. Write 0 when it already is. A positive value turns the picture counter-clockwise. When in doubt between two values, take the smaller. A frame that needs more than 5 degrees is named to the photographer instead of turned.
3. Per frame decide `crop`: the frame goes out as 4:5. `x` and `y` are the centre of what must stay; `size` 1 keeps the largest 4:5 rectangle and a smaller value tightens it. A face, a figure or a sign is never cut by the edge. `size` goes under 1 only when an edge carries something that takes the eye off the subject.
4. Write one English caption per frame: one line, no emoji, what the frame shows and where, by the rules of `README.md`. Propose `series` (the name of the series) and `slug` (lower-case Latin letters, digits and hyphens).
5. A frame with `null` in `decisions.json` is not decided: the photographer set its crop or levelling. Leave the `null` as it is.
6. Write `<run>/decisions.json`, run `pnpm zerno series build`, read its lines, and open every `<run>/sheet-<post>.jpg` with the Read tool.
7. Show the photographer the paths of the sheets and of `<run>/final/`, the list of frames left as they were and the captions, and wait for the answer. Nothing else is run before it.
8. After a yes — `pnpm zerno series keep`; the reply names the folders and the dates. After a no — `pnpm zerno series undo`; the reply names the frames it did not return, if any. After remarks on single frames — `undo`, the changed values in `decisions.json`, and `build` again.
9. Never set a flag, a rating or a label. Run `upload`, `approve` and `schedule` only after the photographer's word, in the order and with the dates `CLAUDE.md` names. Never delete a snapshot.
