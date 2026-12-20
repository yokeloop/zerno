---
name: import
description: Bring a camera card into the OmaRAW catalog — use when the photographer says a card is in, «вставил карту», «импортируй», «новые фото». Runs pnpm zerno import, then sets the places as catalog keywords and reports what came in, per day and per recipe.
---

# Card import

Every command runs from the root of the zerno repository. Flags, ratings and labels are never set.

1. Find the card: `lsblk -o NAME,SIZE,LABEL,MOUNTPOINT`. The built-in reader is `/dev/mmcblk0p1`, exFAT, mounted by udiskie at `/run/media/$USER/disk`; frames are in `DCIM/<NNN>_FUJI/` (RAF and JPG in pairs). Not mounted — ask the photographer to reinsert the card. A card from another camera (Sony `.ARW`) goes through the same command; its recipe has no start values.
2. `command -v exiftool` — empty means `export PATH=/usr/bin/vendor_perl:$PATH` first.
3. `pgrep -x omaraw` — a process means: ask the photographer to close OmaRAW and wait.
4. Dry run of the copy, to tell the photographer the size before anything moves: `raw-sync --dry-run [<card root or DCIM folder>] | tail -25` (without a path it finds the mounted `DCIM/` itself). Name the number of new frames, the days and the gigabytes.
5. `pnpm zerno import [<card>]`. It backs the catalog up, copies the new RAF into `~/Pictures/RAW/<YYYY-MM-DD>/`, adds them with auto-tags, makes the albums (`Import <date> — Fuji card`, day albums under «По дням» → `<YYYY-MM>`), adds the keyword `import-<date>` and gives the start values to frames of a known recipe. Read every line it prints: a day folder with a file left out by hand, or an unknown recipe, is named there.
6. An unknown recipe: show the photographer its frames and its fields (`exiftool -FilmMode -ColorChromeEffect -DRangePriorityAuto -Saturation <file>`). A new recipe needs a calibration of about 30 RAF+JPEG pairs while the card is in (`docs/pipeline.md`, "Calibration"); start it only after the photographer's word.
7. Places. GPS is not in the RAF. Group the new frames by capture time (`DateTimeOriginal` and `OffsetTimeOriginal` in the RAF, `captured_at` in the catalog) and ask the photographer where each stretch was, or use what they already said (tickets, trips). Places are keywords in the catalog, the same names as before: city (`Пхукет`, `Бангкок`, `Чиангмай`, `Вьентьян`…), country where it is not Thailand (`Лаос`, `Бали`), kind of place where it helps (`горы`, `озеро`, `храм`, `аэропорт`, `в пути`). Unclear — `место-не-точно`. Existing names: `sqlite3 -readonly "file:$HOME/.local/share/omaraw/catalog.db?immutable=1" "select name from keywords order by id"`. Setting them: `catalog.select <id>` (second argument `1` adds to the selection), `catalog.addKeyword <name>`, `catalog.clearSelection`, in one `omaraw --catalog ~/.local/share/omaraw/catalog.db apply ops.json`; examples in `docs/pipeline.md`.
8. Check: the number of frames per day album equals the number copied per day; every new frame has a place keyword; `select count(*) from auto_pending` is 0.
9. Report to the photographer: frames per day and place, the recipe of each, how many got start values, anything left without. Then offer the next step: picks in OmaRAW, or candidates from the agent (skill `cull`).

The card is never formatted or written to; the JPEG of the card are not copied (only for a calibration, and only the pairs it needs). No RAF leaves einstein.
