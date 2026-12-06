// Every number of `zerno series` in one place: the size of a post, the grain and
// the sharpening it writes, the sizes of the exported files.

export const POST_SIZE = 10;
export const GRAIN = { strength: 12, scale: 4 };
export const SHARPEN_AMOUNT = 0.3;
export const PREVIEW = { edge: 1600, quality: 90 };
export const MASTER = { edge: 2700, quality: 98 };
export const FRAME = { width: 1440, height: 1800 };
export const MAX_BYTES = 1_450_000;
export const QUALITY = { start: 98, step: 2, floor: 70 };
export const LIMITS = { rotation: 20, minCropSize: 0.3 };
