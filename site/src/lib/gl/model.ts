// Constants of the preview's models of OmaRAW's modules. First fitted on 2026-12-21 to OmaRAW
// renders of three frames (#3700, #3760, #3849) with each control at several values
// (~/.cache/zerno/calib/gen.py renders them in a copy of the catalog; site/calib.html,
// under `pnpm site:dev`, compares and fits), then on 2026-12-22 to the photographer's own
// 81 edits and OmaRAW's renders of them (site/scripts/calib-edits.ts, calib.fitEdits).
// Mean error per channel, 0–255, of the preview against OmaRAW over those 81 edits at 400 px:
// 11.34 (14.82 before the second fit). Third fit the same day over 107 edits, the reservoir's
// among them: 11.58 (11.66 before it), so the constants sit at what these models can give;
// a better figure needs a better model, not another fit. Check it after every `site apply` (CLAUDE.md).
export const MODEL = {
  /** display grey the tone mapper keeps in place */
  grey: 0.1845,
  /** EV of the preview per EV of OmaRAW's exposure */
  exposure: 0.836,
  /** power of the log-logistic curve per unit of sigmoid's middle_grey_contrast */
  sigmoidPower: 1.17,
  /** tone equalizer: EV between the preview's luminance and the one OmaRAW's zones are measured on */
  zoneOffset: 0.5625,
  /** colour calibration: share of the textbook white balance shift */
  temp: 1.05,
  /** EV of green per unit of OmaRAW tint */
  tint: 0.0054,
  /** local contrast: log2 detail gain per unit of bilat.detail */
  clarity: 0.7,
  /** fine detail gain at texture +100: at 1600 px OmaRAW's texture hardly shows */
  texture: 0.03,
  /** share of the local haze taken away at strength 1 */
  dehaze: 0.36,
  /** brightness kept back after the haze is taken away */
  dehazeGain: -0.4,
  /** colour balance chroma: chroma gain per unit */
  chroma: 0.75,
  /** colour balance vibrance: gain on dull colours per unit */
  vibrance: 0.75,
  /** vignette: light taken from (or given to) the corners at brightness ±1 */
  vignette: 1.3,
  /** where the vignette starts, in half-diagonals from the centre */
  vigStart: 0.4,
  /** grain: amplitude at strength 100 */
  grain: 0.09,
  /** grain cell in px at 1600 px */
  grainSize: 1.4,
};
