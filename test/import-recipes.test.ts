// The table of known recipes: a frame gets start values only when its tags
// match a row field by field.
import { test } from "node:test";
import assert from "node:assert/strict";
import { describe, matchRecipe, type Tags } from "../src/import/recipes.ts";

const chrome: Tags = {
  Model: "X100VI",
  FilmMode: "Classic Chrome",
  Saturation: "0 (normal)",
  ColorChromeEffect: "Strong",
  ColorChromeFXBlue: "Weak",
  WhiteBalanceFineTune: "Red +0, Blue +40",
  AutoDynamicRange: "200%",
  CropMode: "n/a",
};

const negativeStrong: Tags = {
  Model: "X100VI",
  FilmMode: "Classic Negative",
  Saturation: "+2 (high)",
  ColorChromeEffect: "Strong",
  ColorChromeFXBlue: "Strong",
  WhiteBalanceFineTune: "Red +0, Blue +0",
  DRangePriority: "Fixed",
  DRangePriorityAuto: "Strong",
  CropMode: "n/a",
};

// The tags of DSCF4988.RAF of 2026-12-03.
const negativeAuto: Tags = {
  Model: "X100VI",
  FilmMode: "Classic Negative",
  Saturation: "+2 (high)",
  ColorChromeEffect: "Strong",
  ColorChromeFXBlue: "Strong",
  WhiteBalanceFineTune: "Red +0, Blue +0",
  DRangePriority: "Auto",
  CropMode: "n/a",
};

test("matchRecipe: Classic Chrome with the calibrated settings", () => {
  for (const AutoDynamicRange of ["200%", "100%"]) {
    for (const CropMode of ["n/a", "Digital Tele-Conv"]) {
      const r = matchRecipe({ ...chrome, AutoDynamicRange, CropMode });
      assert.equal(r?.name, "Classic Chrome", `${AutoDynamicRange} ${CropMode}`);
    }
  }
  assert.deepEqual(matchRecipe(chrome)?.values, [
    ["exposure", "compensate_exposure_bias", 0],
    ["sigmoid", "middle_grey_contrast", 1.8],
    ["colorbalancergb", "chroma_global", -0.22],
  ]);
});

test("matchRecipe: Classic Negative with D-Range Priority Strong", () => {
  for (const ColorChromeEffect of ["Weak", "Strong"]) {
    const r = matchRecipe({ ...negativeStrong, ColorChromeEffect });
    assert.equal(r?.name, "Classic Negative, D-Range Priority Strong", ColorChromeEffect);
    assert.deepEqual(r?.values, [
      ["exposure", "compensate_exposure_bias", 0],
      ["exposure", "exposure", 3.0],
      ["sigmoid", "middle_grey_contrast", 1.3],
      ["colorbalancergb", "chroma_global", 0.25],
    ]);
  }
});

test("matchRecipe: another recipe is null", () => {
  assert.equal(matchRecipe(negativeAuto), null);
  assert.equal(matchRecipe({ ...chrome, ColorChromeEffect: "Weak" }), null);
  assert.equal(matchRecipe({ ...chrome, FilmMode: "Velvia" }), null);
  assert.equal(matchRecipe({ ...chrome, Model: "FinePix X100" }), null);
});

test("describe names the film simulation and the dynamic range mode", () => {
  assert.equal(describe(negativeAuto), "Classic Negative, Color Chrome Strong, D-Range Priority Auto");
  assert.equal(describe(negativeStrong), "Classic Negative, Color Chrome Strong, D-Range Priority Strong");
  assert.equal(describe({ ...chrome, FilmMode: "Velvia" }), "Velvia, Color Chrome Strong, DR 200%");
});
