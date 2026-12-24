// The album's page: days in even rows, one photo over the whole screen, downloads.
const $ = (id) => document.getElementById(id);
const here = location.pathname.replace(/\/$/, "");
const day = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("ru-RU", { day: "numeric", month: "long", timeZone: "UTC" });
const size = (b) => (b >= 1e9 ? (b / 1e9).toFixed(1).replace(".", ",") + " ГБ" : Math.max(1, Math.round(b / 1e6)) + " МБ");
const plural = (n) => n + " " + (n % 10 === 1 && n % 100 !== 11 ? "фотография" : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? "фотографии" : "фотографий");
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

let photos = [], at = 0;

function show(i, push) {
  at = Math.max(0, Math.min(photos.length - 1, i));
  const p = photos[at];
  $("big").src = `${here}/m/${p.file}`;
  $("big").alt = `${day(p.date)}, ${p.place}`;
  $("when").textContent = `${at + 1} / ${photos.length} · ${day(p.date)}`;
  $("save").href = `${here}/full/${p.file}`;
  $("prev").disabled = at === 0;
  $("next").disabled = at === photos.length - 1;
  if (push) { $("view").showModal(); history.pushState({ photo: true }, ""); }
  // the neighbours load ahead
  for (const n of [at + 1, at - 1]) if (photos[n]) new Image().src = `${here}/m/${photos[n].file}`;
}
// Back on a phone closes the photo, not the album
const shut = () => (history.state?.photo ? history.back() : $("view").close());
addEventListener("popstate", () => $("view").open && $("view").close());
$("view").addEventListener("cancel", (e) => { e.preventDefault(); shut(); });
$("view").addEventListener("close", () => { $("big").removeAttribute("src"); document.querySelectorAll(".rows button")[at]?.focus({ preventScroll: false }); });
$("close").onclick = shut;
$("prev").onclick = () => show(at - 1);
$("next").onclick = () => show(at + 1);
addEventListener("keydown", (e) => { if (!$("view").open) return; if (e.key === "ArrowLeft") show(at - 1); if (e.key === "ArrowRight") show(at + 1); });
let from = null;
$("view").addEventListener("touchstart", (e) => { from = e.touches.length === 1 && (window.visualViewport?.scale ?? 1) < 1.05 ? [e.touches[0].clientX, e.touches[0].clientY] : null; }, { passive: true });
$("view").addEventListener("touchend", (e) => {
  if (!from) return;
  const x = e.changedTouches[0].clientX - from[0], y = e.changedTouches[0].clientY - from[1];
  from = null;
  if (Math.abs(x) > 50 && Math.abs(x) > Math.abs(y) * 1.5) show(at + (x < 0 ? 1 : -1));
}, { passive: true });

async function open() {
  const r = await fetch(`${here}/album.json`);
  if (r.status === 401) return location.reload();
  if (!r.ok) throw new Error(r.status);
  const a = await r.json();
  document.title = a.title;
  $("title").textContent = a.title;
  photos = a.days.flatMap((d) => d.photos.map((p) => ({ ...p, date: d.date, place: d.place })));
  $("sub").textContent = `${plural(photos.length)}, ${day(a.days[0].date)} — ${day(a.days.at(-1).date)}`;
  if (a.zips.full) $("get").append(el("a", { href: `${here}/full.zip` }, "Скачать всё ", el("small", {}, size(a.zips.full))));
  if (a.zips.screen) $("get").append(el("a", { href: `${here}/screen.zip` }, "Для телефона ", el("small", {}, size(a.zips.screen))));
  const album = $("album"), seen = new Set();
  album.replaceChildren();
  let i = 0;
  for (const d of a.days) {
    const rows = el("div", { className: "rows" });
    for (const p of d.photos) {
      const n = i++, b = el("button", { onclick: () => show(n, true) }, el("img", { src: `${here}/s/${p.file}`, loading: "lazy", alt: `${day(d.date)}, ${d.place}` }));
      b.style.setProperty("--q", (p.w / p.h).toFixed(4));
      rows.append(b);
    }
    const id = `d${i}`, s = el("section", { id }, el("h2", {}, day(d.date), " ", el("span", {}, d.place)), rows);
    album.append(s);
    if (d.place && !seen.has(d.place)) { seen.add(d.place); $("places").append(el("a", { href: `#${id}` }, d.place)); }
  }
}
open().catch(() => { $("album").replaceChildren(el("p", { className: "wait" }, "Не получилось загрузить альбом. Обновите страницу.")); });
