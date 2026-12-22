# The OmaRAW calls zerno relies on

Read on 2026-12-06 from `omaraw` on einstein, on a throwaway catalog made with
`--new-catalog`. Every call is `omaraw --headless --catalog <catalog> …`; the answer is
one JSON object on stdout. Sections 7–11 were read the same way for `zerno series` on
omaraw 0.1.0-beta.11. Paths are replaced by `/photos/…`, answers are trimmed to the
fields zerno reads. The saved answers are in `test/fixtures/omaraw-*.json`.

## 1. ops — the arguments of the catalog operations

```sh
omaraw --headless --catalog /photos/catalog.db ops --filter relink   # also: album, keyword, select
```

```json
{"op": "catalog.relinkFolder",        "args": [{"name": "folderId", "type": "int"}, {"name": "newPathOrUrl", "type": "QString"}], "returns": "QString"}
{"op": "catalog.createAlbum",         "args": [{"name": "name", "type": "QString"}, {"name": "parentId", "type": "int"}], "returns": "int"}
{"op": "catalog.addSelectionToAlbum", "args": [{"name": "albumId", "type": "int"}], "returns": "void"}
{"op": "catalog.addKeyword",          "args": [{"name": "keyword", "type": "QString"}], "returns": "void"}
{"op": "catalog.select",              "args": [{"name": "id", "type": "int"}, {"name": "mode", "type": "int"}], "returns": "void"}
```

What zerno relies on: `catalog.relinkFolder` takes the id of the `folders` row and the
new path — not the old path. `catalog.createAlbum` takes the name and the parent's id,
0 for the top level. zerno does not call `catalog.select`: the `"photo"` of an `apply`
selects the frame for the catalog operations.

## 2. inspect --photo --full — where a control's value is

```sh
omaraw --headless --catalog /photos/catalog.db inspect --photo 1 --full
```

```json
{"ok": true, "verb": "inspect", "photo": {"id": 1},
 "develop": {
   "params": [
     {"op": "exposure", "field": "exposure", "label": "Exposure", "value": 0.7, "def": 0.7, "min": -18, "max": 18},
     {"op": "sigmoid", "field": "middle_grey_contrast", "label": "Contrast", "value": 1.8, "def": 1.5},
     {"op": "colorbalancergb", "field": "chroma_global", "label": "Chroma", "value": -0.22, "def": 0}
   ],
   "state": {"toolState": {"denoiseExposureParams": [
     {"op": "exposure", "field": "compensate_exposure_bias", "value": 0, "enabled": true}
   ]}}}}
```

What zerno relies on: a control is an object with `op`, `field` and `value`. Three of
the four controls of the start values are in `develop.params`;
`exposure` / `compensate_exposure_bias` is not there and appears only in
`develop.state.toolState.denoiseExposureParams`. `readParam` of `src/omaraw.ts` looks in
`develop.params` first, then in that list. All four names exist as written:
`exposure` / `compensate_exposure_bias`, `exposure` / `exposure`,
`sigmoid` / `middle_grey_contrast`, `colorbalancergb` / `chroma_global`.

## 3. import — a folder again, and a single file

```sh
omaraw --headless --catalog /photos/catalog.db import /photos/seed --mode add --auto-tag
```

| run | answer | `select count(*) from assets` |
|---|---|---|
| the folder again, nothing new | `{"ok": true, "imported": 3, "skipped": 0, "failed": 0}` | 3, unchanged |
| the folder again, one more file in it | `{"ok": true, "imported": 4, "skipped": 0, "failed": 0}` | 4, one row added |
| one file instead of a folder | `{"ok": false, "error": "/photos/seed/DSCF0003.RAF is not a folder"}` | unchanged |

What zerno relies on: a repeat import of a folder adds only the files without a row
and never a second row. `imported` counts every file of the folder, not the new ones,
so zerno judges an import by its own count in `assets`, never by `ok` or `imported`.
`import` takes a folder only, so `importDay` passes the day folder. A file of that folder
the catalog does not hold would be added with the new frames, so `zerno import` stops
before the import and names such a file when the run did not copy it. A folder import
walks subfolders and catalogues RAW files and JPEG, TIFF, PNG, WebP, HEIF, AVIF and
JPEG XL (`/usr/share/doc/omaraw/USER-GUIDE.md`, Importing); zerno checks the same set.

## 4. apply — album, keyword, no edit

```sh
echo '{"photo": 1, "ops": [{"op": "catalog.createAlbum", "args": ["Import check", 0]}]}' \
  | omaraw --headless --catalog /photos/catalog.db apply -
echo '{"photo": 1, "ops": [{"op": "catalog.addSelectionToAlbum", "args": [1]},
                           {"op": "catalog.addKeyword", "args": ["import-check"]}]}' \
  | omaraw --headless --catalog /photos/catalog.db apply -
```

```json
{"ok": true, "done": 1, "failed": 0, "results": [{"index": 0, "ok": true, "op": "catalog.createAlbum", "result": 1}]}
{"ok": true, "done": 2, "failed": 0, "results": [{"index": 0, "ok": true, "op": "catalog.addSelectionToAlbum"},
                                                 {"index": 1, "ok": true, "op": "catalog.addKeyword"}]}
```

What zerno relies on: the album gets a row in `albums` with `parent_id` NULL for the
parent 0, and empty `smart_rule` and `smart_json`; the frame gets rows in
`album_assets` and `asset_keywords`; `select edit_rev from assets where id = 1` stays 0.

## 5. apply — start values by engine.setParam

```sh
echo '{"photo": 1, "ops": [
  {"op": "engine.setParam", "args": ["exposure", "compensate_exposure_bias", 0]},
  {"op": "engine.setParam", "args": ["sigmoid", "middle_grey_contrast", 1.8]},
  {"op": "engine.setParam", "args": ["colorbalancergb", "chroma_global", -0.22]}]}' \
  | omaraw --headless --catalog /photos/catalog.db apply -
```

```json
{"ok": true, "done": 3, "failed": 0, "photo": 1, "historyEnd": 17,
 "firstEdit": "the photo was new, so it first got the automatic first edit (Reset in Develop removes it)",
 "results": [{"index": 0, "ok": true, "op": "engine.setParam"}, {"index": 1, "ok": true, "op": "engine.setParam"},
             {"index": 2, "ok": true, "op": "engine.setParam"}]}
```

What zerno relies on: `edit_rev` of the frame goes from 0 to 4, and
`inspect --photo 1 --full` reads back 0, 1.8 and −0.22 (as 1.7999999523162842 and
−0.2199999988079071: zerno compares within 1e-6).

## 6. apply — catalog.relinkFolder after a move

```sh
mv /photos/seed /photos/moved
echo '{"photo": 1, "ops": [{"op": "catalog.relinkFolder", "args": [1, "/photos/moved"]}]}' \
  | omaraw --headless --catalog /photos/catalog.db apply -
```

```json
{"ok": true, "done": 1, "failed": 0, "results": [{"index": 0, "ok": true, "op": "catalog.relinkFolder", "result": ""}]}
```

What zerno relies on: `select path from folders` and `select path from assets` show
`/photos/moved` for the folder's row and for every frame of it; the ids and `edit_rev`
stay the same.

## 7. list --flag pick — the frames the photographer picked

```sh
omaraw --headless --catalog /photos/catalog.db list --flag pick
```

```json
{"ok": true, "verb": "list", "count": 25,
 "photos": [{"id": 1, "filename": "DSCF0001.RAF", "path": "/photos/raw/DSCF0001.RAF",
             "capturedIso": "2026-12-05T15:22:07", "flag": 1, "rating": 0}]}
```

What `zerno series` relies on: the frames are the rows of `photos`, each with `id`,
`filename`, `path` and `capturedIso` (local time, no zone). A pick is `flag` 1;
`list --rating N` takes the frames with N stars or more in the same shape.

## 8. inspect --photo --full — crop, history position and the four modules

```sh
omaraw --headless --catalog /photos/catalog.db inspect --photo 1 --full
```

```json
{"ok": true, "verb": "inspect", "photo": {"id": 1},
 "develop": {
   "crop": {"cx": 0, "cy": 0, "cw": 1, "ch": 1, "enabled": false, "origW": 5152, "origH": 7728, "ratioN": -1, "ratioD": -1},
   "historyEnd": 11,
   "params": [
     {"op": "sharpen", "field": "amount",   "value": 0.5,  "def": 0.5,  "min": 0,    "max": 2,   "enabled": false},
     {"op": "grain",   "field": "strength", "value": 25,   "def": 25,   "min": 0,    "max": 100, "enabled": false},
     {"op": "grain",   "field": "scale",    "value": 7.5,  "def": 7.5,  "min": 0.09, "max": 30,  "enabled": false},
     {"op": "ashift",  "field": "rotation", "value": 0,    "def": 0,    "min": -180, "max": 180, "enabled": false}
   ]}}
```

What `zerno series` relies on: a frame nobody edited has `develop.crop.enabled` false and
the rows of `grain`, `sharpen` and `ashift` with `enabled: false`, their `value` at `def`.
A field counts as the frame's own only when its row is `enabled: true`: `series` never
reads a `value` alone. `develop.crop.origW` and `origH` are the frame's size, upright.
`develop.historyEnd` is the frame's position in its Develop history. The saved answer is
`test/fixtures/series-inspect-plain.json`.

## 9. apply — a snapshot and its history position

```sh
echo '{"photo": 1, "ops": [{"op": "catalog.saveSnapshot", "args": [1, "check before"]},
                           {"op": "catalog.snapshots", "args": [1]}]}' \
  | omaraw --headless --catalog /photos/catalog.db apply -
```

```json
{"ok": true, "done": 2, "failed": 0, "photo": 1, "historyEnd": 14,
 "firstEdit": "the photo was new, so it first got the automatic first edit (Reset in Develop removes it)",
 "results": [{"index": 0, "ok": true, "op": "catalog.saveSnapshot", "result": 1},
             {"index": 1, "ok": true, "op": "catalog.snapshots",
              "result": [{"id": 1, "name": "check before", "historyEnd": 14, "createdAt": "2026-12-06T15:20:06"}]}]}
```

What `zerno series` relies on: `results[0].result` is the new snapshot's id, and the row
with that id in `results[1].result` carries `historyEnd`, the position `undo` returns to.
A frame never opened in Develop gets OmaRAW's automatic first edit on its first `apply`,
before the snapshot, so the snapshot holds the frame as it opens.

## 10. apply — horizon, crop, grain, sharpening and the export

```sh
echo '{"photo": 1, "ops": [
  {"op": "engine.setParam", "args": ["grain", "strength", 12]},
  {"op": "engine.setParam", "args": ["grain", "scale", 4]},
  {"op": "engine.setParam", "args": ["sharpen", "amount", 0.3]},
  {"op": "engine.setParam", "args": ["ashift", "cropmode", 2]},
  {"op": "engine.setParam", "args": ["ashift", "rotation", 1.5]},
  {"op": "engine.setCrop", "args": [0.1, 0.1, 0.9, 0.9, 4, 5]},
  {"op": "engine.exportJpeg", "args": ["/photos/look.jpg", 1600, 90]}]}' \
  | omaraw --headless --catalog /photos/catalog.db apply -
```

```json
{"ok": true, "done": 7, "failed": 0, "photo": 1, "historyEnd": 20,
 "results": [{"index": 0, "ok": true, "op": "engine.setParam"}, "…",
             {"index": 5, "ok": true, "op": "engine.setCrop"},
             {"index": 6, "ok": true, "op": "engine.exportJpeg", "wrote": "/photos/look.jpg"}]}
```

`inspect --photo 1 --full` afterwards:

```json
{"crop": {"cx": 0.1, "cy": 0.1, "cw": 0.9, "ch": 0.9, "enabled": true, "ratioN": 4, "ratioD": 5},
 "historyEnd": 20,
 "params": [{"op": "sharpen", "field": "amount",   "value": 0.30000001192092896, "enabled": true},
            {"op": "grain",   "field": "strength", "value": 12,  "enabled": true},
            {"op": "grain",   "field": "scale",    "value": 4,   "enabled": true},
            {"op": "ashift",  "field": "rotation", "value": 1.5, "enabled": true},
            {"op": "ashift",  "field": "cropmode", "value": 2,   "enabled": true}]}
```

What `zerno series` relies on: the answer ends with `historyEnd`, one step per
`engine.setParam` and `engine.setCrop`; `engine.exportJpeg` adds no step. The four
numbers of `engine.setCrop` are left, top, right and bottom in fractions of the upright
frame, and `inspect` shows them as `cx`, `cy`, `cw`, `ch` — `cw` and `ch` are the right
and the bottom edge, not a width and a height. The two ratio arguments do not shape the
crop: `look.jpg` came out 1065×1600, the frame's own 2:3, so `series` computes the 4:5
rectangle itself. OmaRAW takes a wrong module or field name without an error, so `series`
reads every value back. The saved answer is `test/fixtures/series-inspect-edited.json`.

## 11. apply — engine.jumpHistory returns the frame

```sh
echo '{"photo": 1, "ops": [{"op": "engine.jumpHistory", "args": [14]}]}' \
  | omaraw --headless --catalog /photos/catalog.db apply -
```

```json
{"ok": true, "done": 1, "failed": 0, "photo": 1, "historyEnd": 14,
 "results": [{"index": 0, "ok": true, "op": "engine.jumpHistory"}]}
```

What `zerno series` relies on: after the jump to the `historyEnd` of the snapshot row,
`inspect` shows `develop.crop.enabled` false, `historyEnd` 14 and the rows of `grain`,
`sharpen` and `ashift` off at their defaults, and a second `inspect` in a new process shows
the same. OmaRAW has no operation that restores a snapshot; the snapshot stays in the
History panel.

## The open window

With an OmaRAW window open, every call that opens a catalog answers, with exit 1
(`/usr/share/doc/omaraw/cli.md`, Notes):

```json
{"ok": false, "error": "Its Develop data is already open in another OmaRAW window."}
```

## 13. apply — a quarter turn, the horizon and the crop together (measured 2026-12-21)

On a copy of the catalog (copy `engine-library.db` with `catalog.db`: the edits live there),
frame 3830, then 3811:

```json
{"photo": 3830, "ops": [
  {"op": "engine.setParam", "args": ["flip", "orientation", 3]},
  {"op": "engine.setParam", "args": ["ashift", "cropmode", 2]},
  {"op": "engine.setParam", "args": ["ashift", "rotation", 8]},
  {"op": "engine.setCrop",  "args": [0.0, 0.0, 0.5, 1.0, -1, -1]},
  {"op": "engine.exportJpeg", "args": ["/tmp/t.jpg", 400, 80]}]}
```

What `zerno site apply` relies on: `flip` / `orientation` is -1 (automatic) until set;
`inspect` gives the automatic value as `develop.crop.orientation`. In quarter turns clockwise
the values go 0 → 5 → 3 → 6 → 0 (0 is the sensor as it lies, 3 half a turn). The turn comes
first, then `ashift` levels: a positive `rotation` turns the picture counterclockwise, and
`cropmode` 2 cuts the empty corners keeping the proportions. `engine.setCrop` takes fractions
of the turned and levelled picture: `[0, 0.5, 1, 1]` after `rotation` 8 gave the lower half of
the levelled picture. `site apply` takes about 15 s a frame with a 2400 px export.

## 14. apply — back to a history step, values of many frames, film tables (measured 2026-12-21)

On a copy of the catalog (`~/.cache/zerno/omtest2`):

```json
{"photo": 3849, "ops": [
  {"op": "engine.jumpHistory", "args": [107]},
  {"op": "engine.setParam", "args": ["vignette", "brightness", -0.5]},
  {"op": "engine.exportJpeg", "args": ["/tmp/j.jpg", 400, 85]}]}
```

What `zerno site apply` relies on: `engine.jumpHistory` takes the step `historyEnd` of
`inspect` named; the frame is then exactly as it was at that step, and the next change
cuts the steps after it (history 109 → jump to 107 → one change → 108 steps). So every
apply goes back to the frame's start first and the site's edit replaces the last one.
`engine.setParam` on a module that is off switches it on.

```json
{"ops": [
  {"op": "engine.currentValues", "args": [false], "photo": 3700},
  {"op": "engine.exportJpeg", "args": ["/tmp/3700.jpg", 1600, 90], "photo": 3700},
  {"op": "engine.currentValues", "args": [false], "photo": 3701}]}
```

Each op names its own `photo`, so one OmaRAW process serves many frames: its start-up
costs about 2 s, a 1600 px render about 6 s. `engine.currentValues` answers in `result`
with the same `{op, field, value, enabled}` rows as `develop.params` of `inspect`.
The film tables: `engine.selectCreativeProfile` takes `builtin:<n>` or the path of an
imported `.cube` (`~/.local/share/omaraw/omaraw/creative-profiles/<name>_sRGB--<hash>.cube`),
`omarawprofile` / `amount` 0–200 sets its strength; `catalog.applyPreset` takes a preset's name.

One OmaRAW process at a time on einstein, whichever catalog: a second one answers
`Its Develop data is already open in another OmaRAW window.` even on a copy.

## The colour tools of the site (2026-12-22)

- `colorequal`: `hue_*` in degrees added, `sat_*` and `bright_*` factors 0–2 (1 changes nothing), for red, orange, yellow, green, cyan, blue, lavender, magenta. The camera recipes already use it (`sat_red` 1.15), so the site's mixer multiplies the start's values: `Start.mixer`.
- `primaries`: `red_hue` … in radians (±0.349), `red_purity` … 1 changes nothing. `omarawgrade`: `lift_H` 140 is green, 320 magenta, `lift_C` 0.05 is already strong; it tints from the shadows up into the midtones.
- `engine.setCurveLinked [bool]`, then `engine.setCurve [channel 0–2, xs, ys, 2]` (2: monotone Hermite; 14 points are taken). Linked, the curve moves the luminance and leaves the colour. Its axis is scene light, about `(x · 0.373)^(1/3.34)`, not the display's tones: `omarawCurve()` in `src/site/edit.ts` carries the points over. OmaRAW has no slider for the saturation of the curve.
- `engine.importCreativeProfile [path]` wants some photo named in the call, though it changes nothing in it; the `.cube` lands in the profile library shared by every catalog, as `<file name>--<hash>.cube`. About 1.3 s each.
- A trial in `~/.cache/zerno/sandbox` leaves its edits there: delete the copy's `catalog.db` after it, or later base copies are rendered from the trial.

Colour and light, measured on 2026-12-23 (#3370 by day, #3232 by night; mean change of 255 levels at the end of a slider):

- OmaRAW's own «Saturation» is `colorbalancergb.saturation_global` (−1 is grey exactly); «Chroma» is `chroma_global`, a finer control. The site moved half of Chroma until edits of `scale: 3`.
- `vibrance` ±1 and `hazeremoval.strength` ±1 are strong (colour ×2.7; −62 levels in the midtones). What looked weak was the preview.
- `shadhi.shadows` +100 lifts the darks by 70–80 levels, about twice the nine zones of `toneequal`, with halos; `shadhi.highlights` touches only what is nearly white. The site stays with the zones, now up to their limit of 2 EV.
- One export takes about 8 s whatever its size: plan calibration renders accordingly.
- `omarawhalation`: `strength`, `scatter`, `dye`, `boost`, `threshold`, each 0–100. At the default threshold of 60 the glow hardly shows; at 20 it is CineStill's (measured on #3437 and #3232 on 2026-12-23).
