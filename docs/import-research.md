# Import research: what other tools do at import

Scope: input for `zerno import` (relink moved day folders, copy new RAF files into
`<root>/<YYYY-MM-DD>/`, back up the OmaRAW catalog, add frames, albums, keyword
`import-<date>`, start values for two known in-camera recipes, second run adds nothing).

## 1. darktable (import dialog and lua-scripts)

Read:
- https://docs.darktable.org/usermanual/development/en/module-reference/utility-modules/lighttable/import/
- https://github.com/darktable-org/lua-scripts (files `contrib/autostyle.lua`,
  `official/apply_camera_style.lua`, `official/import_filter_manager.lua`,
  `official/import_filters.lua`, `contrib/fujifilm_ratings.lua`)

**What it does at import**
- Two modes: "add to library" (files stay in place, database entries and XMP sidecars
  are written; option "select only new images") and "copy & import" (copies, then adds
  the copies; an existing sidecar is not read, a new one is created). Copy naming:
  "base filmroll's directory", "filmroll name" (default `$(YEAR)$(MONTH)$(DAY)_$(JOBCODE)`),
  "keep original filename", "file naming pattern".
- "apply metadata" sets metadata fields and tags ("tags": comma-separated) on all imported
  images; "initial rating" (default 1) and "ignore exif rating" are set at import.
- Lua events `post-import-image` / `post-import-film` run scripts after import.
  `autostyle.lua` reads one EXIF tag with exiftool (its example is Fuji AutoDynamicRange
  = 200% -> style DR200) and applies a style. `apply_camera_style.lua` applies a
  per-camera style that approximates the in-camera JPEG; its changelog notes it once
  applied styles twice on reimport. `import_filters.lua` filters the file list before
  import (skip JPEG; prefer RAW over JPEG with the same basename).
  `fujifilm_ratings.lua` copies the in-camera JPEG rating onto the RAF.
- The manual page says nothing about styles on import, or about duplicate handling
  beyond "select only new images". How film rolls relate to library folders is not
  explained for "add to library".

**What zerno import takes from it**
- The pattern "EXIF tag via exiftool -> table of known recipes -> apply a develop
  starting point on `post-import`", and the same Fuji fields (Auto Dynamic Range).
- Tags applied to the whole import batch (our `import-<date>` keyword).
- Importing in place and only adding what is new.

**What it leaves out and why**
- Initial rating and EXIF/in-camera ratings: zerno sets no ratings or flags.
- Styles for every camera and file filters (JPEG/RAW): one camera, RAF only, two recipes.
- Copy naming patterns: zerno has one fixed layout, `<root>/<YYYY-MM-DD>/`.
- Re-application on reimport (the `apply_camera_style` bug): zerno skips frames that
  already carry edits, so a second run changes nothing.

## 2. Lightroom Classic (Auto Import, presets on import)

Read through the search snippets of Adobe's help pages; the pages themselves answered
HTTP 403 to an automated fetch:
- https://helpx.adobe.com/ie/lightroom-classic/desktop/import-photos/photo-video-import-options.html
- https://helpx.adobe.com/au/lightroom-classic/desktop/import-photos/import-photos-automatically.html

**What it does at import**
- The import window's "Apply During Import" panel takes a Develop settings preset, a
  metadata preset and comma-separated keywords, applied to every photo of the import.
  For proprietary raw files the metadata goes to the XMP sidecar, not into the raw file.
- Auto Import watches one folder (its subfolders are not watched; a folder that already
  holds photos cannot be chosen), moves new files into a destination folder and imports
  them into the catalog, optionally into a collection, with the same Develop, metadata
  and keyword choices as the import window.

**What zerno import takes from it**
- Keywords and an album (a collection in Lightroom) given to the whole import.
- Develop settings applied at import, so a frame opens with a starting point.

**What it leaves out and why**
- One Develop preset for the whole import: the right start values depend on the recipe
  of each frame, so zerno picks them per frame from its EXIF and leaves unknown recipes
  alone. OmaRAW presets also replace the film pipeline; zerno sets three or four
  controls with `engine.setParam` instead.
- A watched folder: the card is brought in by one command the artist runs, with OmaRAW
  closed, not by a background watcher.
- Metadata presets (copyright, contact): not asked for.

## 3. Earlier report on the Derive page `wq6cxhvp`

Not read: the page answered HTTP 404 to a plain fetch (it needs a signed-in reader), and
this session had no Derive tool. What follows is the summary of the page in the dotfiles
journal entry of 2026-12-02, not the page itself.

**What it does at import** — by that summary, the import command is a row of resumable
stages, and the stages that need no catalog run when the card is inserted, through
udiskie.

**What zerno import takes from it** — resumable stages: a run that stops after the copy
keeps its files in `import-pending.json`, and the next run finishes them; every stage
checks what is already done, so a second run adds nothing.

**What it leaves out and why** — the start on card insert through udiskie: the plan of
ZRN-4 leaves a timer or a watcher out, and the catalog stages need OmaRAW closed, which a
background start cannot promise.
