// Constants of the preview's models of OmaRAW's modules. First fitted on 2026-12-21 to OmaRAW
// renders of three frames (#3700, #3760, #3849) with each control at several values
// (~/.cache/zerno/calib/gen.py renders them in a copy of the catalog; site/calib.html,
// under `pnpm site:dev`, compares and fits), then on 2026-12-22 to the photographer's own
// 81 edits and OmaRAW's renders of them (site/scripts/calib-edits.ts, calib.fitEdits).
// Mean error per channel, 0–255, of the preview against OmaRAW over those 81 edits at 400 px:
// 11.34 (14.82 before the second fit). Third fit the same day over 107 edits, the reservoir's
// among them: 11.58 (11.66 before it), so the constants sit at what these models can give;
// a better figure needs a better model, not another fit. Check it after every `site apply` (CLAUDE.md).
// 2026-12-23: chroma, vibrance, saturation and dehaze follow the formulas of colorbalancergb and
// hazeremoval (darktable's source, which OmaRAW is built on) in scene light: 8.71 over 267 edits,
// and at the ends of these sliders the preview moves as far as the RAF (it moved a third before).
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
  /** dehaze: share of hazeremoval's strength, and its raw level per unit of the base's scene light */
  dehaze: 0.92,
  hazeLevel: 0.5,
  /** colour balance, by colorbalancergb's own formulas in scene light: 1 is the module's own strength */
  chroma: 1,
  vibrance: 1,
  /** saturation above zero (below it goes to grey exactly), and the lightness it takes */
  saturation: 1,
  satDark: 2,
  /** vignette: light taken from (or given to) the corners at brightness ±1 */
  vignette: 1.3,
  /** where the vignette starts, in half-diagonals from the centre */
  vigStart: 0.4,
  /**
   * Fitted on 2026-12-22 to renders of #1984 and #3849 with one control moved at a time:
   * the mixer in Oklab, its eight hues from `mixOffset` on
   */
  mixOffset: 24, mixWidth: 0.48, mixHue: 0.95, mixSat: 1.19, mixBright: 2.09, mixDark: 1,
  /** calibration: what a primary's hue +0.17 rad and purity ×1.4 add to the identity, Rec. 2020, by rows */
  primHue: [[-0.0576, 0.0496, 0.0056, 0.0227, -0.038, 0.0137, -0.0286, -0.0164, 0.0407], [0.175, -0.1647, -0.0001, 0.0296, -0.0132, -0.0139, 0.0118, 0.0415, -0.0441], [-0.2219, 0.0333, 0.163, -0.0314, 0.0856, -0.0554, -0.01, -0.0117, 0.0195]],
  primPurity: [[0.0032, -0.0139, 0.0073, -0.0536, 0.041, 0.0122, -0.0226, -0.0209, 0.0163], [0.1146, -0.1169, 0.0063, 0.0258, -0.0381, 0.0125, 0.008, -0.0496, 0.0216], [0.1929, -0.0778, -0.0988, 0.0442, 0.0701, -0.1073, 0.0166, -0.0142, -0.0029]],
  /** shadows tint at the end of its slider: scene light added to red, green, blue */
  liftGreen: [-0.0458, 0.0018, -0.0079], liftMagenta: [0.02, -0.0018, 0.0058],
  /** halation: strength, reach in thousandths of the long side, the light it starts at, its colour in scene light */
  halo: 0.92,
  haloSize: 10.8,
  haloFrom: 0.108,
  haloTint: [1, 0.218, 0.124],
  /** grain: amplitude at strength 100 */
  grain: 0.09,
  /** grain cell in px at 1600 px */
  grainSize: 1.4,
};
