# From the card to a develop "as the camera rendered it": what was learned

The full pass of 2026-12-02 (379 RAF of a Fujifilm X100VI, trip of 26.11–01.12), done by hand before `zerno import` existed, and the repeat of 2026-12-05. The Russian original with every step: Derive `k1hnjr7b`. Research behind it: Derive `wq6cxhvp` (horizon, crop, import), `hvmokech` (one recipe in the camera and in OmaRAW), `5sqzoazw` (OmaRAW films and presets).

**The one thing not to lose.** OmaRAW (its darktable engine) subtracts the exposure compensation set on the camera's dial by default. Three `engine.setParam` values on every unedited frame fix that; a preset does not. `zerno import` sets them for the two known recipes.

## The photographer's conditions

- Flags, stars and colour labels are the photographer's. OmaRAW refuses `setRating`, `setFlag`, `setLabel` from the command line; reading them is fine.
- Horizon and crop only on flagged frames.
- The develop repeats the camera, not OmaRAW's automatic: the photographer sets the look in the camera when shooting.
- Frames the photographer edited are not touched: batch changes only on `assets.edit_rev = 0`. `edit_rev` 1–3 are real edits (print film, grain, crop), not only the start values.
- RAF and all processing stay on einstein; only publish-ready JPEG go to the bucket on curie.
- The camera is not connected over USB without the photographer's word.
- Justify the size of a job first: 30 pairs were enough for a calibration, not 901 JPEG.
- Large steps once the data is there: dates and places from tickets, not frame by frame.

## Copy

- The card in the built-in reader: `/dev/mmcblk0p1`, exFAT, no label, mounted by udiskie at `/run/media/$USER/disk`. Frames in `DCIM/<NNN>_FUJI/` as RAF+JPG pairs; the camera's own database in `FFDB/`.
- `raw-sync --dry-run | tail -25`, then `raw-sync`. It copies only RAW files into `~/Pictures/RAW/<YYYY-MM-DD>/` by capture date, only adds, never touches the card. JPEG are not copied.
- Without `exiftool` on `PATH` `raw-sync` sorts by file date, not capture date. It lives in `/usr/bin/vendor_perl`.

## Catalog

- One OmaRAW process at a time: an open window or a second `apply` is refused with "already open". Ask the photographer to close the window; do not retry in a loop.
- Every call names the catalog: `omaraw --catalog ~/.local/share/omaraw/catalog.db …`. Without it OmaRAW opens the last catalog it used — once that was a trial catalog, and the call failed with "no photo 887".
- Adding: `omaraw --catalog … import ~/Pictures/RAW/<day> --mode add --auto-tag` (files stay in place). OmaRAW imports a whole folder.
- Albums: `catalog.createAlbum [name, parentId]`; parent ids from `omaraw --catalog … inspect | jq '.albums'`, they differ per catalog. Frames go in through the selection: `catalog.select [id]` (second argument `1` adds to the selection instead of replacing it), `catalog.addSelectionToAlbum [albumId]`, `catalog.clearSelection`.
- Keywords and places: select the frames, `catalog.addKeyword [name]`. A wrong one comes off the same way: select, `catalog.removeKeyword [name]`; the full list of operations is `omaraw --headless ops`. Places are keywords (city, country outside Thailand, kind of place), `место-не-точно` when unclear. GPS is not in the RAF; capture time and zone are (`DateTimeOriginal`, `OffsetTimeOriginal`, e.g. `+07:00`). Never write GPS or dates into the RAF itself.
- Auto-tags (offline, 80 kinds of objects): `catalog.autoTagEnabled true`, select, `catalog.scanSelectionAutoTags`, `catalog.autoTagPending`, `catalog.clearSelection`. Check: `asset_auto_tags` rows for the frames, empty `auto_pending`.
- Previews without developing: `exiftool -b -PreviewImage -w <dir>/%f.jpg <files>`, then `montage` into sheets.

An `ops.json` for `omaraw --catalog … apply ops.json`:

```json
{"ops":[
  {"op":"catalog.select","args":[3158]},
  {"op":"catalog.select","args":[3159,1]},
  {"op":"catalog.addKeyword","args":["Пхукет"]},
  {"op":"catalog.clearSelection"}
]}
```

## Why OmaRAW renders frames flat

- `exposure.compensate_exposure_bias = 1` by default: the engine subtracts the dial's compensation (292 of 379 frames had one, −1.67 to +3).
- On top, `exposure = 0.7` on every frame, and `sigmoid` with contrast 1.5: soft, flat.
- The recipe is read from the RAF itself, no camera needed: `exiftool -q -T -FilmMode -ColorChromeEffect -ColorChromeFXBlue -WhiteBalanceFineTune -HighlightTone -ShadowTone -Saturation -AutoDynamicRange -DRangePriorityAuto -ExposureCompensation <files> | sort | uniq -c`.
- Dynamic range: read `AutoDynamicRange`. `DynamicRange` says `Standard` on every frame. OmaRAW brings DR200 back itself (`exposure.compensate_hilite_pres = 1` by default).

## Start values of the known recipes

| Recipe | Values |
|---|---|
| Classic Chrome (Color Chrome Strong, FX Blue Weak, WB R+0 B+40, no D-Range Priority) | `exposure.compensate_exposure_bias` 0, `sigmoid.middle_grey_contrast` 1.8, `colorbalancergb.chroma_global` −0.22 |
| Classic Negative, saturation +2, D-Range Priority Strong (RAW about 2 stops under) | `exposure.compensate_exposure_bias` 0, `exposure.exposure` 3.0, `sigmoid.middle_grey_contrast` 1.3, `colorbalancergb.chroma_global` 0.25 |

Mean ΔE against the camera JPEG: Classic Chrome 13.1 → 5.35 on 30 pairs; Classic Negative 21.0 → 6.15 on 30 pairs. The Classic Chrome LUT of abpy/FujifilmCameraProfiles was worse (ΔE 9.25): it expects another tone curve.

The preset id 14 «X100VI · как камера» does not replace the three calls: `saveCurrentPreset` does not store `compensate_exposure_bias`.

## Calibration of a new recipe

Only for a new recipe, and short: stop at a good result. While the card is in, pick about 30 RAF+JPEG pairs across scene brightness (`LightValue`), exposure compensation and days; copy only those JPEG. Work in a separate catalog (`omaraw --catalog calib.db --new-catalog import raw --mode add`), compare with `calib.py` in `~/Pictures/calibration/x100vi-classic-chrome/` (run as `uv run --with numpy --with pillow calib.py`): per frame `engine.resetHistory` → the `setParam` under test → `engine.exportJpeg` at 600 px, the camera JPEG scaled the same with `ImageOps.exif_transpose`, both cut 8 % at the edges, compared in Lab (mean ΔE, lightness shift, P95−P5 range, saturation ratio). Frames shot with the digital teleconverter (`CropMode`) have a cropped JPEG: crop the render to `JPEG width / 7728` or leave them out. Afterwards delete the trial catalog and remove it from `recent` in `~/.config/omaraw/omaraw.conf`, or OmaRAW opens it next time.

## Batch edits

- Back the catalog up first (5.9 GB): `sqlite3 -readonly ~/.local/share/omaraw/catalog.db ".backup '$HOME/.local/share/omaraw/backups/<name>.db'"`.
- Frames: `select id from assets where model='X100VI' and edit_rev=0`. Try three frames, look, then the rest.
- Batches of 100 with a `.done` mark per batch, `omaraw --catalog … apply <batch>.json --keep-going`; one `engine.setParam` with `"photo": <id>` per value. 100 frames take about 12 minutes.
- A wrong name or value can pass silently with `ok`: check a few frames with `inspect --photo <id> --full`.

## Traps

- `engine.applyValuesTo` without a named photo is refused; use `setParam` with `"photo"`.
- `engine.correctGeometry` does nothing without a window, though it answers ok. Horizon: `straightenAlong`, or the `ashift` module's rotation (a positive angle turns the picture counter-clockwise).
- No X100VI profile in Lensfun 0.3.4, and none needed: distortion and chromatic aberration in the RAF are zero; only vignetting (about −0.5 stop in the corners) is corrected, from the RAF's data.
- zsh: a variable holding a list is not split into words (use an array); a glob with no match aborts the whole command.

- The Develop edits are not in `catalog.db` but in `engine-library.db` next to it. A copy of the catalog for a trial needs both files; a copy of `catalog.db` alone opens every frame at OmaRAW's defaults (exposure 0.7, contrast 1.5), which looks like lost start values and is not.
- One OmaRAW process at a time on the laptop, whatever the catalog: a headless call on a sandbox copy answers "Its Develop data is already open in another OmaRAW window" while another one runs. Run calibration renders and `site push` one after the other.
- An OmaRAW process starts in about 2 s; give `apply` many frames at once (each op names its `photo`) instead of one call per frame.
- `pnpm site:dev` stops serving a folder of `site/public/` that is deleted and made again under it; replace the files inside, not the folder.

## The site: an effect that reads what it writes loops forever

A Svelte `$effect` tracks every state it reads synchronously, inside the functions it calls too. `App.svelte` loaded a selection in an effect whose loader read `sel` before it wrote it: every answer started the effect again, and the page asked the server about 13 times a second while the photographer only looked at the grid; switching selections back and forth stacked such loops and the grid flickered between the placeholder and the frames (2026-12-22). Loads that write state go through `untrack`, and an answer lands only if it is the newest request. After a change of the page, count the requests on a quiet page: `performance.getEntriesByType('resource')` over 5 seconds must not grow.

## Large intermediate files

Previews of thousands of frames do not go to `/tmp`: 2800 camera previews are 12 GB and fill the quota of the session's folder, after which other commands lose their output. Work in `~/.cache/zerno/<topic>`, take many files per `exiftool` call, and delete the full-size previews batch by batch.

## Trials in a copy of the catalog

Never try things in `~/.cache/zerno/sandbox`: `site push` renders the base copies there and refreshes it only when the real catalog is newer, so a trial left in it would end up in the previews. Copy the two databases into a folder of its own (`cp --reflink=auto`), delete it afterwards. A trial changes the frames it touched for the next trial too: jump back to the start (`engine.jumpHistory`) before measuring, or the numbers lie (2026-12-22: doubled shadows left on #1768 looked like a fault of the new tone scale).

## The installed app keeps its first colours

The phone's app was installed on 2026-12-21 with `#0e0e0e` in the manifest. The manifest turned black a day later, but the bar under the app stayed `rgb(14,14,14)` even after a reinstall (2026-12-24): Android's package of a web app is built by Google by the address and the `id` of the manifest. A change of the manifest's colours or icons gets a new file name and a new `id` (`site/public/grain.webmanifest`), then the app is installed again. What a package holds: `chrome://webapks` on the phone. Confirmed on the phone the same day.

## Telegram

- A link `t.me/<bot>?start=<code>` brings nothing to the bot when the chat is already open: Telegram only shows a Start button at the bottom, and people do not see it (2026-12-24). A step that waits for the link must also start from any message.
- The address of the bot's app is set by the bot itself (`setChatMenuButton`, `grain-bot profile`); BotFather's Configure Mini App only adds the button in the bot's profile.
- Telegram on Android keeps a header of its own over the page: Back at 27 px from the left, its buttons at 24 and 72 px from the right, on a screen 413 px wide. To try the page as there: a browser with `window.TelegramWebviewProxy = { postEvent() {} }` set before it loads, 413 × 807.
