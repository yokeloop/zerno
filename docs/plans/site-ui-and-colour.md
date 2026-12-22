# The site: screens, large display, colour tools

The photographer's feedback of 2026-12-22 after a day of work on `https://photo.x9b.dev`, turned into steps. Their screenshots: `~/.local/state/zerno/feedback-2026-12-22/` on einstein (file order is the order of the points below; not in git). The canvas: `https://claude.ai/artifact/84hDDpBP6DPPDYzxT8bovC` (slug `3933fb8f-7447-4b09-aa1d-60eb7bb31cc5`, files `project/*.dc.html`; read its `SKILL.md` before the first change of a session).

What the photographer likes and what stays: how the site looks now («мне нравится, как оно выглядит сейчас, и в принципе там все удобно»), the word chips of the phone editor for speed, the order of the post screen. More comments on UX are announced; add them here.

## Done on 2026-12-22

A, B, C1–C6 and D1–D3 are on the site and on the canvas. The photographer reviews tool by tool; their comments go below this list.

- The canvas is written from the live page: `site/scripts/canvas.mjs` (26 screens at 390, 1440 and 2560 px). Run it again after every change of a screen.
- C1: a post more than an hour late no longer goes out by itself (photographer: «если время прошло публикации, то на ручном приводе»).
- C4: a reject moves on, a pick stays, because the stars come after it. A pick of a frame nobody edited takes the 4:5 crop along.
- C5: the wide weights sit under `scale: 2`; the first touch of one of the four sliders moves an old edit over and halves its other values.
- D: no migration was needed, the new fields are left out of an edit while they change nothing.
- D2: no «Saturation Adjustment»: OmaRAW has no twin for it. Ask before building one of our own.
- Preview against OmaRAW, mean error of 255 on two clean frames: Shadows +100 24 → 9 and 19 → 10, Highlights −100 7 → 4 and 26 → 6 (before → after the model); the mixer and the curve show the right direction and about the right strength, the calibration is the roughest.

## Films, presets and styles (done 2026-12-22)

The photographer: more films than Fujifilm's, presets that do not look alike, and a selection that remembers its own settings («этот пресет как бы сохранился сбоку, как пресет этой коллекции»); the mixer «не очень нужен».

- 92 films in seven groups (Kodak, Slide, Negative, Instant, Cinema, Cross, B&W) next to Fujifilm's eleven; 49 presets in eight groups next to X Weekly's fourteen. Both are drawn as tiles on the frame at hand, a group at a time.
- Checked in OmaRAW on #3780: nine films and six presets, colour and tone as on the page.
- Lightroom's own and paid presets are not copied. A `.cube` or an enhanced `.xmp` the photographer owns can be imported (`engine.importCreativeProfile`).
- Open: OmaRAW's looks and presets (OmaRAW, Mine, Спектр) still show «render only».

## Selections, variants and one layout (done 2026-12-23)

From the photographer's second round and their references (Lightroom mobile, RapidRAW).

- Library and sidebar by stage, with what is left; «Finish» in a selection.
- «This selection» in the order of making, variants as dots, − and + move the whole look by half a stop; what was tried stays beside its style until the editor closes. Copy and paste are gone.
- Desktop: Adjust and Filters are tabs on the right; under 1180 px Presets joins them. Phone: six tools with icons, one panel of one height, a section of Light in sight without scrolling, Curve inside Light, Mixer and Calibration inside Color, a second tap on a tool puts the panel away.
- The black and white presets were in colour because the browser kept the old list of films for ever: the list is now asked for by its content (`__LOOKS__`).
- Saturation, Vibrance, Dehaze, the four tone sliders: `scale: 3`, `docs/omaraw-calls.md`.

## Order of work

1. The canvas catches up with the site as it is today (step A), then gets the new screens (step B). The photographer says yes to B.
2. Then the site, one step per commit and deploy, the canvas changed in the same step whenever the build departs from it.

Step C1 may go first: «Beware Bike» waits for it.

## A. The canvas equals the site

Complexity: medium — many artboards, no decisions. Rows «Phone», «Desktop — culling and fine work» and «Lists» still show the first design (the name zerno, Album screens that became Series and Compose, a different editor). Redraw them from the live site at 390, 1440 and 2560 px; delete the artboards that have no screen (`PAlbum`, `DAlbum`), rename the brand to grain. Check: for every route of `site/src/App.svelte` there is one artboard per width, and a screenshot of the site laid beside it shows no difference in layout, labels or order.

## B. New screens on the canvas

Complexity: medium. The calendar (C1), the large display (C2), the grid (C3), the editor as the one frame screen with decisions and the filmstrip, phone and desktop (C4), the phone's tool row (C6), Mixer, Curve and Calibration (D).

## C. The site

### C1. Several posts a day and a calendar that shows the taken days

Complexity: medium — the rule «one post a day» sits in two repositories.

- Now: the date is the browser's own field, it shows nothing about other posts; a second post on a day is refused.
- Wanted: the whole «Beware Bike» on one day, each post at its own time — morning, midday, evening — set in the calendar; in the calendar the days that already have posts are marked, with what stands there.
- Calendar: a component of our own (`site/src/ui/Calendar.svelte`) in place of `<input type="date">`: a month, a dot or a small cover on a day with a post, the state by colour (draft with a date, approved, queued, published), the posts of the chosen day listed under it with their times, and the time of this post set in the same place. Data is already on the page: `pub.series` and `pub.published` (`site/src/lib/posts.svelte.ts`).
- Lift the limit: `approve()` in `src/site/store.ts` (the «taken» refusal), the clash check in `src/site/queue.ts`, and the «a day takes one post» guard in `dueEntries()` in `src/schedule.ts` here and in `~/dotfiles/tools/photo-post/src/schedule.ts`, with their tests; dirac gets it by `git pull` in `~/dotfiles` (record it in `pool/machines/dirac.md`). A day that is shared is said in words beside the Approve button, not refused.
- One run of the timer publishes one post, every ten minutes: posts given the same time, say three at 16:20, go out at 16:20, 16:30 and 16:40, in the order of the series. Ties are broken by the folder number, which follows the order they are queued in. Show the real times in the queue.
- `planDates()` keeps giving a free day to a post nobody dated.

### C2. The large display (Apple Cinema Display, about 2560 px wide)

Complexity: medium. Fine on the laptop, falls apart at 2560: on the post screen the column stops at 808 px, a gap of 1200 px opens before the preview, the footer with Approve hangs in the middle of the page with emptiness under it (`.cols`, `main` and `footer` in `site/src/Compose.svelte`); the grid is centred at 1400 px while its chips stand at the left edge (`site/src/Grid.svelte`).

- The post screen: frames and texts side by side from about 1800 px, the frames larger, the preview next to the content and not at the far edge, the footer at the bottom of the window, Approve near the day it names.
- One content width per kind of screen, chips, title and grid on the same left edge. Thumbnails grow with the display (about 220–260 px at 2560).
- Check every screen at 390, 900, 1180, 1440, 1920 and 2560 px, by screenshot.

### C3. The grid without the ladder

Complexity: low. `places` in `site/src/Grid.svelte` starts a new row whenever the place changes, so a themed selection becomes a staircase of single frames. One continuous grid for every selection; the place and the day go into the caption of a cell on hover and into the editor. Grouping by place only as a switch, off by default, and then all frames of a place together.

### C4. A click opens the editor

Complexity: high — two screens become one, on two layouts.

- Now: a click opens `Viewer.svelte` (reject, stars, Edit, pick), and only from there the editor. The photographer either rejects at once or edits first and decides at the end: «этот экран не нужен и тут нужен экран сразу редактирования».
- The editor (`site/src/Editor.svelte`) is the frame's screen: reject, stars and pick live in it, always in sight on the desktop, in the bar over the tools on the phone. Keys P, X, U, 0–5, ← → keep working there; E and the viewer's route go away, old links `?f=<id>` open the editor.
- Moving to another frame saves the edit in hand first. A look without the tools stays: a key (and a tap on the picture on the phone) hides everything but the frame; before/after and Versions stay reachable.
- Filmstrip: on the desktop a row of thumbnails under the picture, the current one centred, marks for picked, rejected, edited, following the filter of the grid. On the phone one button toggles a thin row of thumbnails: on, a tap on a frame goes there and closes the row, the button closes it too; nothing else to learn, and it takes no room while it is off. The swipe stays.
- Decisions are per selection (`flags` in `src/site/store.ts`): the editor needs the slug, as the viewer has it.
- Keep only the neighbours' pictures and one WebGL engine alive while walking; measure memory and requests over 40 frames (the trap of the looping effect: `docs/pipeline.md`).

### C5. Highlights, Shadows, Whites, Blacks that do something

Complexity: medium. Asked: is it the JPEG or the calibration? Neither, mostly: the scale is ours and it is weak. Measured in OmaRAW itself on 2026-12-22, mean change in levels of 255 by the brightness of the pixel before:

| Frame, slider | 0–40 | 40–100 | 100–180 | 180–255 |
|---|---|---|---|---|
| #1977 (night) Shadows +100 | +3 on 56 % of the frame | +15 | −1 | 0 |
| #1977 Highlights −100 | 0 | −12 | −32 | −6 |
| #1977 Whites −100 | 0 | −1 | −17 | −29 |
| #1768 (day) Shadows +100 | +14 on 51 % | +15 | 0 | +2 |
| #1768 with the zones doubled | +42 | +30 | −1 | +7 |

`ZONE_WEIGHTS` in `src/site/edit.ts` give at most 1 EV on one zone of OmaRAW's tone equalizer, Shadows reach only −5…−3 EV while a night frame lives below −6, and OmaRAW takes ±2 EV per zone. So: widen the zones (Shadows down to −7, Highlights up to 0), up to 2 EV at ±100, Whites and Blacks with a real end point; compare the feel with Lightroom's at ±50 and ±100 on five frames, two of them at night. Then fit the preview again (`calib.fitEdits`). The base copy is an 8-bit JPEG: past about +2 EV in deep shadows the preview will show steps that the RAF does not have; say so in the editor or send a 16-bit or a lifted second base.

Old edits must not change their look: keep a `scale` field in the edit (absent = the old weights) and use the new weights only for edits that touch these sliders again.

### C6. The phone's tool row

Complexity: low. The word chips are quick and stay the default; a setting (in the editor's menu, kept in `localStorage`) switches them to round icons as on the canvas, with an amber dot on a changed one. The bottom menu grows to the size on the canvas (44 px targets, larger type, the line under the active one). Bring undo, redo, Before and the title of the frame to one drawing on both sides.

## D. Colour tools

Every tool goes the same way: fields in `Edit` with defaults in `normalize()`, OmaRAW values in `toOmaraw()` and `plan()`, a shader stage, sliders, copy and paste groups, the word in the history, calibration on real renders, a line in `docs/omaraw-calls.md`.

**Trap for all of them:** `saveEdit` finds an already rendered version by comparing the stored JSON text (`versions.edit = ?`). New fields change that text: normalise the stored edits once when the table opens, or going back to an old version will ask for a new render.

### D1. Color Mixer, by colour

Complexity: medium. Eight round swatches, one chosen, three sliders: Hue, Saturation, Luminance; no «All» view. OmaRAW's `colorequal` has exactly this: `hue_*`, `sat_*`, `bright_*` for red, orange, yellow, green, cyan, blue, lavender, magenta (ranges to be read from `engine.params`). A picker on the picture that chooses the swatch under the finger is a good later addition.

### D2. Curve

Complexity: high. A curve for the whole tone, then R, G, B; plus the slider «Saturation Adjustment» the photographer named. First find out what OmaRAW gives: `engine.setCurve`, `setParametric`, `setCurveLinked`, `curve`, `resetCurve` exist, their arguments and the module they move are not measured yet; a slider for the saturation of the curve may have no twin there — then say so to the photographer before building one of our own.

### D3. Calibration

Complexity: medium. `primaries` in OmaRAW: `red_hue`, `red_purity`, `green_*`, `blue_*`, `achromatic_tint_hue`, `achromatic_tint_purity`. Hue and Saturation of the three primaries map one to one. «Shadows (Tint)» does not: the achromatic tint moves all greys, not the shadows only — look at `omarawgrade` or `colorbalancergb` for the shadows. Process versions have no meaning here and are left out.

## Answered by the photographer (2026-12-22)

- Times on a shared day: the photographer sets a different time for each post in the calendar, «что-нибудь утром, в обед и вечером». The ten minutes between posts of one and the same time are only the fallback.
- The list of frames on the phone: a toggle — switch it on, choose a frame, it goes away. «Тут надо подумать, как не переусложнить.»
