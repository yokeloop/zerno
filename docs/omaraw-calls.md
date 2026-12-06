# The OmaRAW calls zerno relies on

Read on 2026-12-06 from `omaraw` on einstein, on a throwaway catalog made with
`--new-catalog`. Every call is `omaraw --headless --catalog <catalog> …`; the answer is
one JSON object on stdout. Paths are replaced by `/photos/…`, answers are trimmed to the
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

## The open window

With an OmaRAW window open, every call that opens a catalog answers, with exit 1
(`/usr/share/doc/omaraw/cli.md`, Notes):

```json
{"ok": false, "error": "Its Develop data is already open in another OmaRAW window."}
```
