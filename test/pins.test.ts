// Pinterest reads a feed per board: every photo gets a day, what is out keeps it, and the feed never shows what waits.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { OpenAlbum } from "../src/moments/open.ts";
import { addDays, photoKey, planPins, spread, townOf, type PinPlan } from "../src/moments/pins.ts";
import { dayAt, feedOf } from "../src/moments/server.ts";

const album = (title: string, n: number, from = 1): OpenAlbum => ({ title, lead: "Lead.", place: "Phuket", from: "", to: "", chapters: [{ n: 1, name: "One", text: "", count: 2 }], photos: Array.from({ length: n }, (_, i) => ({ file: `${from + i}-abcdef12.jpg`, w: 4, h: 5, taken: "2026-11-01" })) });
const albums = new Map([["a", album("A", 12)], ["b", album("B", 4, 100)]]);
const plan: PinPlan = { start: "2026-12-29", pace: [{ days: 2, perDay: 3 }, { perDay: 5 }], boards: [{ slug: "x", title: "X", about: "Night street photography", series: ["a"] }, { slug: "y", title: "Y", about: "Street photography", series: ["b"] }] };

test("pins: the pace by the day, every board from the first day, no photo twice", () => {
  const { boards, out } = planPins(plan, albums, new Map([["a/1", { title: "two people in a corner", alt: "Two people stand in a lit corner." }], ["a/2", { title: "Улица", alt: "Street" }]]), new Map([["a/1", "Phuket, Thailand"]]), "2026-12-29");
  const all = boards.flatMap((b) => b.items), on = (d: string) => all.filter((p) => p.day === d).length;
  assert.deepEqual(["2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01"].map(on), [3, 3, 5, 5]);
  assert.ok(boards.every((b) => b.items[0].day === "2026-12-29"));
  assert.deepEqual([all.length, Object.keys(out).length], [16, 16]);
  assert.deepEqual(boards[0].items.slice(0, 1).map((p) => [p.key, p.title, p.text]), [["a/1", "Two people in a corner, Phuket", "Two people stand in a lit corner. Night street photography in Phuket, Thailand by Ivan Hilkov, from the series A."]]);
  assert.equal(boards[0].items.find((p) => p.key === "a/2")!.title, "A: One");
});

test("pins: what is out keeps its day when the page is made again, also with a new render and a new series", () => {
  const first = planPins(plan, albums, new Map(), new Map(), "2026-12-29");
  const more = new Map([["a", { ...album("A", 12), photos: album("A", 12).photos.map((p) => ({ ...p, file: p.file.replace("abcdef12", "00ff00ff") })) }], ["b", album("B", 9, 100)]]);
  const again = planPins({ ...plan, out: first.out }, more, new Map(), new Map(), "2026-12-30");
  for (const [k, d] of Object.entries(first.out)) if (d <= "2026-12-30") assert.equal(again.out[k], d);
  const days = Object.values(again.out);
  assert.deepEqual([days.length, days.filter((d) => d === "2026-12-30").length, days.filter((d) => d === "2026-12-31").length], [21, 3, 5]);
});

test("pins: a photo kept out has no pin", () => {
  assert.equal(planPins({ ...plan, skip: ["b/100"] }, albums, new Map(), new Map(), "2026-12-29").out["b/100"], undefined);
});

test("pins: names of photos, days, lists laid evenly", () => {
  assert.deepEqual([photoKey("3174-ab12cd34.jpg"), photoKey("01-03-2735.jpg")], ["3174", "01-03-2735"]);
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.deepEqual(spread([["a", "b", "c", "d"], ["1", "2"]]), ["a", "1", "b", "c", "2", "d"]);
  assert.deepEqual([townOf(["храм", "Чиангмай"]), townOf(["горы"])], ["Chiang Mai, Thailand", undefined]);
  assert.equal(dayAt(Date.parse("2026-12-29T17:30:00Z")), "2026-12-30");
});

test("pins: the feed shows a photo from its day on, with its picture and its own link", () => {
  const dir = mkdtempSync(join(tmpdir(), "zerno-pins-"));
  mkdirSync(join(dir, "a/m"), { recursive: true });
  for (const p of albums.get("a")!.photos) writeFileSync(join(dir, "a/m", p.file), "JPEG");
  const board = planPins(plan, albums, new Map([["a/1", { title: "black & white", alt: "" }]]), new Map(), "2026-12-29").boards[0];
  const xml = feedOf(board, "https://o", dir, "2026-12-29");
  assert.equal(xml.match(/<item>/g)!.length, board.items.filter((p) => p.day === "2026-12-29").length);
  assert.match(xml, /<title>Black &#38; white<\/title><link>https:\/\/o\/a\?photo=1<\/link>/);
  assert.match(xml, /<enclosure url="https:\/\/o\/a\/m\/1-abcdef12\.jpg" length="4" type="image\/jpeg"\/>/);
});
