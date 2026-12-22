// The presets of the library: a film table with tone, colour and finish around it, made
// for the photographer's own subjects (street, night, travel) on 2026-12-22. Exposure is
// left out on purpose: the frame keeps the one it has, so presets can be tried one after
// another on a frame already brought to its brightness.
import type { Curves, Edit } from "../../../src/site/edit";
import type { Preset } from "./presets.svelte";

const film = (name: string, amount = 100): Edit["look"] => ({ key: `film:${name}`, amount });
const fuji = (name: string, amount = 100): Edit["look"] => ({ key: `fuji:${name}`, amount });

/** Blacks lifted by `b`, whites held back by `w`: the faded print. */
const fade = (b: number, w = 0.03): Curves => ({ m: [[0, b], [0.25, 0.25 + b * 0.3], [0.75, 0.75 - w * 0.2], [1, 1 - w]] });
/** An S through the middle by `k`. */
const punch = (k: number): Curves => ({ m: [[0, 0], [0.25, 0.25 - k], [0.75, 0.75 + k], [1, 1]] });

type Row = [name: string, note: string, edit: Partial<Edit>];
const group = (g: string, rows: Row[]): Preset[] => rows.map(([name, note, edit]) => ({ name, note, group: g, edit: { scale: 3, ...edit } }));

export const LIBRARY: Preset[] = [
  ...group("Street", [
    ["Bangkok Noon", "Kodachrome, hard sun, deep sky", { look: film("Kodachrome 64"), contrast: 18, highlights: -22, vibrance: 12, clarity: 10, grain: 14 }],
    ["Old Town", "warm Portra, soft shadows", { look: film("Portra 400"), temp: 250, highlights: -20, shadows: 18, vibrance: 8, grain: 20 }],
    ["Taxi", "Ektar, loud reds and yellows", { look: film("Ektar 100"), contrast: 12, vibrance: 18, blacks: -10, grain: 10 }],
    ["Concrete", "colour held back, hard midtones", { look: film("Silver Retained", 80), contrast: 20, clarity: 22, saturation: -12, grain: 24 }],
    ["Corner Shop", "Superia, green shade, everyday", { look: film("Superia 400"), tint: -6, shadows: 12, contrast: 8, grain: 26 }],
    ["After Rain", "cool negative, open shadows", { look: film("Fuji 400H"), temp: -350, shadows: 22, highlights: -12, dehaze: 8, grain: 16 }],
    ["Dust", "Vista, dry and yellow", { look: film("Agfa Vista 200", 80), temp: 400, saturation: -10, curve: fade(0.05), grain: 28 }],
  ]),
  ...group("Night", [
    ["CineStill 800T", "cool tungsten film, red glow around the lamps", { look: film("Portra 800"), temp: -700, tint: -8, shadows: 14, highlights: -18, vibrance: 10, halation: 60, grain: 28 }],
    ["CineStill Pushed", "the same film two stops over, black and burning", { look: film("Portra 800 Pushed"), temp: -550, tint: -6, contrast: 14, blacks: -18, vibrance: 14, halation: 90, grain: 44 }],
    ["CineStill Warm", "lamps left yellow, a soft halo", { look: film("Portra 800"), temp: 250, shadows: 10, highlights: -22, clarity: -8, halation: 50, grain: 26 }],
    ["Neon", "deep black, colour only in the light", { look: film("Portra 800 Pushed"), blacks: -22, vibrance: 22, highlights: -18, dehaze: 6, grain: 26 }],
    ["Tungsten 800", "cool shadows, warm lamps", { look: film("Superia 800"), temp: -450, tint: -6, shadows: 14, highlights: -20, grain: 34 }],
    ["Night Bus", "green tubes, tired light", { look: film("Tension Green", 70), contrast: 10, shadows: 10, grain: 32 }],
    ["Blue Hour", "blue over everything but the windows", { look: film("Crisp Winter", 55), temp: -500, highlights: -14, blacks: -8, grain: 14 }],
    ["Last Train", "teal shadows, amber lamps", { look: film("Teal and Orange", 65), highlights: -15, blacks: -8, vignette: -14, grain: 22 }],
    ["Bar Light", "amber and brown, close", { look: film("Polaroid 690 Warm", 70), temp: 350, contrast: 10, vignette: -20, grain: 28 }],
    ["Ultramarine", "night made of one colour", { look: film("Foggy Night", 100), temp: -350, contrast: 30, highlights: 12, grain: 20 }],
  ]),
  ...group("Faded", [
    ["Family Album", "1970s print, warm and pale", { look: film("Elite Color 400"), temp: 450, saturation: -14, curve: fade(0.09, 0.05), grain: 24 }],
    ["Postcard", "Kodachrome left in the window", { look: film("Kodachrome 200"), saturation: -8, curve: fade(0.07, 0.04), vibrance: 10, grain: 16 }],
    ["Milk", "low contrast, pale colour", { look: film("Portra 400 Soft"), contrast: -18, shadows: 20, saturation: -16, curve: fade(0.08, 0.02), grain: 14 }],
    ["Out of Date", "HG 1600 past its day", { look: film("Superia HG 1600"), tint: 8, curve: fade(0.05, 0.05), grain: 42 }],
    ["Sun Bleached", "yellow light, lost blues", { look: film("Drop Blues", 60), temp: 500, contrast: -8, curve: fade(0.06, 0.02), grain: 18 }],
  ]),
  ...group("Cinema", [
    ["Teal Street", "teal and orange, quiet", { look: film("Teal and Orange Soft"), contrast: 8, highlights: -14, grain: 16 }],
    ["Hong Kong 1994", "green shadows, red skin, grain", { look: film("Elite Chrome X-Pro", 55), highlights: -20, vibrance: 14, vignette: -16, grain: 36 }],
    ["Bleak", "grey-green, no comfort", { look: film("Bleak Teal", 75), contrast: 14, saturation: -10, clarity: 12, grain: 22 }],
    ["Silver Screen", "bleach bypass, hard", { look: film("Silver Hard", 45), highlights: -25, clarity: 14, saturation: -12, grain: 26 }],
    ["Desert", "amber land, pale sky", { look: film("Smokey", 80), temp: 300, contrast: 18, grain: 14 }],
    ["Late Show", "purple shadows, gold light", { look: film("Late Sunset", 50), highlights: -10, vignette: -14, grain: 18 }],
    ["Dream", "pink air, turquoise shade", { look: film("Teal Magenta Gold", 70), clarity: -18, highlights: -10, grain: 12 }],
  ]),
  ...group("Instant", [
    ["SX-70", "yellow whites, teal blacks", { look: film("PX-70", 75), clarity: -10, vignette: -16, grain: 12 }],
    ["Cold Pack", "669 from the fridge", { look: film("Polaroid 669 Cold", 70), contrast: 8, vignette: -12, grain: 14 }],
    ["Shoebox", "brown and warm", { look: film("PX-680 Warm", 60), contrast: 10, vignette: -18, grain: 18 }],
    ["Peel Apart", "FP-100c, clean and bright", { look: film("Fuji FP-100c"), contrast: 6, vibrance: 8, grain: 10 }],
    ["Expired Pack", "orange fog", { look: film("Time Zero Expired", 130), contrast: 16, grain: 24 }],
  ]),
  ...group("Slide", [
    ["Magazine 1985", "Ektachrome VS, dense", { look: film("Ektachrome 100 VS"), contrast: 10, highlights: -18, vibrance: 10, grain: 10 }],
    ["Rainforest", "Velvia greens", { look: film("Velvia 50"), shadows: 16, vibrance: 10, grain: 6 }],
    ["Cross Process", "slide in the wrong bath", { look: film("Lomo X-Pro 200"), contrast: 16, vibrance: 14, vignette: -26, grain: 28 }],
    ["Redscale", "film loaded back to front", { look: film("Lomo Redscale"), temp: 600, contrast: 12, grain: 26 }],
  ]),
  ...group("B&W", [
    ["Tri-X Street", "grit and deep black", { look: film("Tri-X 400"), contrast: 22, blacks: -14, clarity: 16, grain: 44 }],
    ["Tri-X at 1600", "pushed until it breaks", { look: film("Tri-X 400 Pushed"), highlights: -14, clarity: 20, grain: 62 }],
    ["Tokyo Dark", "black first, light last", { look: film("Neopan 1600"), contrast: 34, blacks: -28, clarity: 24, vignette: -18, grain: 56 }],
    ["HP5 Grey", "long middle, no drama", { look: film("HP5 Plus 400"), shadows: 18, highlights: -14, grain: 34 }],
    ["Red Filter", "black skies", { look: film("Rollei Retro 80s"), contrast: 10, shadows: 16, grain: 20 }],
    ["Infrared", "white leaves, night at noon", { look: film("Rollei Infrared", 80), shadows: 45, grain: 30 }],
    ["Newsprint", "flat, grey, soft", { look: film("T-Max 3200"), curve: fade(0.08, 0.06), grain: 52 }],
    ["Warm Print", "chocolate blacks", { look: film("PX-100 Warm", 85), curve: punch(0.04), grain: 26 }],
    ["Selenium", "cold blacks", { look: film("PX-100 Cold", 70), curve: punch(0.05), grain: 20 }],
  ]),
  ...group("Fujifilm", [
    ["Chrome Quiet", "Classic Chrome, held back", { look: fuji("classic chrome"), highlights: -20, shadows: 14, saturation: -8, grain: 18 }],
    ["Chrome Hard", "Classic Chrome past 100", { look: fuji("classic chrome", 150), contrast: 26, blacks: -8, grain: 22 }],
    ["Negative Dusk", "Classic Neg, cool shadows", { look: fuji("classic neg"), temp: -300, tint: 6, highlights: -16, grain: 24 }],
    ["Nostalgia", "Nostalgic Neg, amber light", { look: fuji("nostalgic neg"), temp: 300, curve: fade(0.05), grain: 26 }],
    ["Eterna Matte", "soft cinema, lifted black", { look: fuji("eterna"), contrast: 8, curve: fade(0.06), grain: 16 }],
  ]),
];
