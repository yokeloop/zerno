// Constants of the preview's models of OmaRAW's modules, fitted on 2026-12-21 to OmaRAW
// renders of three frames (#3700, #3760, #3849) with each control at several values
// (~/.cache/zerno/calib/gen.py renders them in a copy of the catalog; site/calib.html,
// under `pnpm site:dev`, compares and fits). Mean error per channel, 0–255, of the
// preview against OmaRAW's render, and in brackets with no preview change at all:
// exposure 4.0 (25.3), contrast 4.0 (18.7), temp 6.3 (12.4), tint 4.0 (7.2),
// saturation 3.3 (5.4), vibrance 5.2 (7.7), tone zones 5.2 (6.9), clarity 11.0 (14.9),
// texture 3.1 (3.1), dehaze 12.2 (22.2), vignette 3.9 (6.2).
export const MODEL = {
  /** display grey the tone mapper keeps in place */
  grey: 0.1845,
  /** EV of the preview per EV of OmaRAW's exposure */
  exposure: 1,
  /** power of the log-logistic curve per unit of sigmoid's middle_grey_contrast */
  sigmoidPower: 1.3,
  /** tone equalizer: EV between the preview's luminance and the one OmaRAW's zones are measured on */
  zoneOffset: 0.75,
  /** colour calibration: share of the textbook white balance shift */
  temp: 1,
  /** EV of green per unit of OmaRAW tint */
  tint: 0.009,
  /** local contrast: log2 detail gain per unit of bilat.detail */
  clarity: 0.7,
  /** fine detail gain at texture +100: at 1600 px OmaRAW's texture hardly shows */
  texture: 0.03,
  /** share of the local haze taken away at strength 1 */
  dehaze: 0.6,
  /** brightness kept back after the haze is taken away */
  dehazeGain: -0.2,
  /** colour balance chroma: chroma gain per unit */
  chroma: 0.75,
  /** colour balance vibrance: gain on dull colours per unit */
  vibrance: 1.5,
  /** vignette: light taken from (or given to) the corners at brightness ±1 */
  vignette: 1.3,
  /** where the vignette starts, in half-diagonals from the centre */
  vigStart: 0.4,
  /** grain: amplitude at strength 100 */
  grain: 0.09,
  /** grain cell in px at 1600 px */
  grainSize: 1.4,
};
