# grain light: JPEG photos edited in the browser, and a light stand-in for RAF

Asked by the photographer on 2027-01-01. Built the same day as a project of its own, c41 (`yokeloop/c41`, `~/c41`, https://c41.x9b.dev), not in grain: what follows is the research it began with. Open below is answered: the base Pixel 10 saves a true Bayer DNG, and c41 develops it on its server through LibRaw, without JPEG XL.

## The wish

Photos of a Kodak Charmera (1440×1080 JPEG) and of a Google Pixel 10 go into grain from the phone, are edited there, and the finished JPEG goes back to the phone for posting. No laptop, no OmaRAW. RAF frames keep their present way.

## What is true of the editor today

- The page edits a JPEG: OmaRAW's render of the frame's start, 1600 px, 8 bits, developed in WebGL2 (`site/src/lib/gl/engine.ts`).
- The result on the screen is a preview. The final file is rendered by OmaRAW from the RAF (`site apply`); the preview differs from it by 8.71 of 255 on average (`model.ts`).
- For a JPEG source the browser's render can be the final file, so the preview and the result are the same picture.

## Missing for JPEG photos

1. Upload from the phone: the original kept on fermi next to its 1600 and 400 px copies, an id of its own outside the OmaRAW catalog.
2. A start for such a frame: the engine expects OmaRAW's start values.
3. Export at full size in the browser. The engine's textures take the whole picture at once: large Pixel files have to be checked against the phone's texture limit. Grain and halation scale with the size.
4. Save and share on the phone; whether it works inside Telegram is not checked.
5. `site apply`, `series` and `queue` must pass over these frames.
6. The phone writes coordinates into its JPEG: strip them on export.

Limits of the source: a 4:5 crop of a Charmera frame is 864×1080. Ultra HDR of the Pixel is lost in an edit: the ordinary picture inside the file is what gets edited.

## Formats: measured on 2027-01-01

Chrome 159 on Linux, software WebGL, a ramp of 4096 tones put into an `RGBA16F` texture, distinct tones read back:

| Source | through `<img>` | through `createImageBitmap` |
|---|---|---|
| PNG 16 bit | 3073 | 256 |
| JPEG XL 16 bit | 3073 | 256 |
| AVIF 12 bit | 2820 | 256 |
| AVIF 10 bit | 1024 | 256 |

3073 is all a half float holds of this ramp. grain uses `createImageBitmap` and an `RGBA8` texture today, so it would see 256 whatever the format.

Sizes, X100VI frames developed by LibRaw to 16 bits (JPEG XL distance 1, AVIF quality 85; not matched for equal quality):

| Frame | RAF | JPEG q92, 8 bit | AVIF 12 bit | JPEG XL 16 bit |
|---|---|---|---|---|
| DSCF5254, 40 MP | 40.2 MB | 4.8 MB | 3.5 MB | 2.2 MB |
| DSCF5254, 2584 px | | 0.49 MB | 0.36 MB | 0.25 MB |
| DSCF5255, 2584 px | | 0.48 MB | 0.30 MB | 0.26 MB |
| DSCF5256, 2584 px | | 1.04 MB | 0.92 MB | 0.71 MB |

- No browser opens RAF or DNG by itself; LibRaw exists as WebAssembly, not tried here. HEIC is not displayed by Chrome.
- JPEG XL: on in Chrome since 155 (October 2026, Wikipedia); caniuse lists Chrome for Android 159. Not tried on the photographer's phone.
- None of these is a RAW: demosaicing and white balance are done. To keep what a RAF holds in the highlights the render must leave room above white (a log curve), not only have more bits.

## Proposal

1. JPEG photos first: upload, edit, save. The JPEG is stored as it is; converting it to another format adds nothing.
2. Then a trial of the light stand-in: three RAF, rendered by OmaRAW into 16-bit JPEG XL with room in the highlights, edited on the phone and compared with OmaRAW's own render. AVIF 12 bit if the phone's browser refuses JPEG XL.
3. Only if the eye sees no difference: RAF frames get the browser's final render as well. The RAF and the film tables through OmaRAW stay until then.

Open: does the base Pixel 10 save DNG? DNG files of a Pixel 10 exist (Adobe forum), the model is not named for certain. Look in the camera's settings.
