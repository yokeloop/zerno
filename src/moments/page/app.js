// The album's page: a cover, days in even rows, one photo over the whole screen, downloads.
const $ = (id) => document.getElementById(id);
const here = location.pathname.replace(/\/$/, "");
const say = (d, o) => new Date(d + "T12:00:00Z").toLocaleDateString("ru-RU", { ...o, timeZone: "UTC" });
const day = (d) => say(d, { day: "numeric", month: "long" });
const size = (b) => (b >= 1e9 ? (b / 1e9).toFixed(1).replace(".", ",") + " ГБ" : Math.max(1, Math.round(b / 1e6)) + " МБ");
const plural = (n) => n + " " + (n % 10 === 1 && n % 100 !== 11 ? "фотография" : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? "фотографии" : "фотографий");
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

let photos = [], at = 0;
const strip = $("strip"), view = $("view");

// Every photo has its place in a strip the browser itself scrolls and snaps, so a swipe
// follows the finger; only the photo on the screen and its neighbours carry a picture.
function fill() {
  for (const [i, s] of [...strip.children].entries()) {
    const near = Math.abs(i - at) <= 2;
    if (near && !s.firstChild) {
      const p = photos[i], img = el("img", { alt: `${day(p.date)}${p.place ? ", " + p.place : ""}`, width: p.w, height: p.h, decoding: "async" });
      img.style.backgroundImage = `url("${here}/s/${p.file}")`;
      img.src = `${here}/m/${p.file}`;
      s.append(img);
    } else if (!near && s.firstChild) s.replaceChildren();
  }
}
function tell(i) {
  at = i;
  const p = photos[at];
  $("count").textContent = `${at + 1} / ${photos.length}`;
  $("when").textContent = `${day(p.date)}${p.place ? ", " + p.place : ""}`;
  $("save").href = `${here}/full/${p.file}`;
  $("prev").disabled = at === 0;
  $("next").disabled = at === photos.length - 1;
  fill();
}
const go = (i) => { i = Math.max(0, Math.min(photos.length - 1, i)); tell(i); strip.scrollTo({ left: i * strip.clientWidth, behavior: "instant" }); };
function show(i) {
  view.classList.remove("bare");
  view.showModal();
  history.pushState({ photo: true }, "");
  document.documentElement.classList.add("still");
  go(i);
}
strip.addEventListener("scroll", () => {
  const i = Math.round(strip.scrollLeft / strip.clientWidth);
  if (view.open && i !== at && photos[i]) tell(i);
}, { passive: true });
// a turned phone or a resized window keeps the photo it showed
new ResizeObserver(() => { if (view.open) strip.scrollTo({ left: at * strip.clientWidth, behavior: "instant" }); }).observe(strip);
strip.addEventListener("click", () => view.classList.toggle("bare"));

// Back on a phone closes the photo, not the album
const shut = () => (history.state?.photo ? history.back() : view.close());
addEventListener("popstate", () => view.open && view.close());
view.addEventListener("cancel", (e) => { e.preventDefault(); shut(); });
view.addEventListener("close", () => {
  document.documentElement.classList.remove("still");
  for (const s of strip.children) s.replaceChildren();
  const b = document.querySelectorAll(".rows button")[at];
  b?.scrollIntoView({ block: "nearest", behavior: "instant" });
  b?.focus({ preventScroll: true });
});
$("close").onclick = shut;
$("prev").onclick = () => go(at - 1);
$("next").onclick = () => go(at + 1);
addEventListener("keydown", (e) => {
  if (!view.open) return;
  const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: photos.length - 1 }[e.key];
  if (to !== undefined) { e.preventDefault(); go(to); }
});

async function open() {
  const r = await fetch(`${here}/album.json`);
  if (r.status === 401) return location.reload();
  if (!r.ok) throw new Error(r.status);
  const a = await r.json();
  document.title = a.title;
  $("title").textContent = a.title;
  photos = a.days.flatMap((d) => d.photos.map((p) => ({ ...p, date: d.date, place: d.place })));
  $("sub").textContent = `${plural(photos.length)}, ${day(a.days[0].date)} — ${day(a.days.at(-1).date)} ${a.days.at(-1).date.slice(0, 4)}`;
  if (a.cover) { $("cover").src = `${here}/m/${a.cover}`; $("cover").hidden = false; }
  if (a.zips.full) $("get").append(el("a", { href: `${here}/full.zip` }, "Скачать все фотографии", el("small", {}, `Один архив, полный размер, ${size(a.zips.full)}`)));
  if (a.zips.screen) $("get").append(el("a", { href: `${here}/screen.zip` }, "Облегчённый архив", el("small", {}, `Все фотографии для телефона, ${size(a.zips.screen)}`)));

  strip.replaceChildren(...photos.map(() => el("div")));

  const album = $("album"), links = new Map();
  album.replaceChildren();
  let i = 0, place = null, month = null;
  for (const [k, d] of a.days.entries()) {
    const rows = el("div", { className: "rows" });
    for (const p of d.photos) {
      const n = i++, b = el("button", { onclick: () => show(n) }, el("img", { src: `${here}/s/${p.file}`, loading: "lazy", decoding: "async", alt: `Фотография ${n + 1}, ${day(d.date)}` }));
      b.style.setProperty("--q", (p.w / p.h).toFixed(4));
      rows.append(b);
    }
    const s = el("section", { id: `d${k + 1}` }, el("h2", {}, day(d.date), el("span", {}, [d.place, say(d.date, { weekday: "long" }), plural(d.photos.length)].filter(Boolean).join(", ").replace(/^./, (c) => c.toUpperCase()))), rows);
    album.append(s);
    if (d.place && d.place !== place) { $("days").append(el("b", {}, d.place)); place = d.place; month = null; }
    // a day whose place is not known does not stand under the last place
    const apart = !d.place && place;
    if (apart) place = month = null;
    const m = d.date.slice(0, 7), link = el("a", { href: `#${s.id}`, title: day(d.date) }, m === month ? String(+d.date.slice(8)) : say(d.date, { day: "numeric", month: "short" }).replace(".", ""));
    month = m;
    if (apart) link.className = "apart";
    $("days").append(link);
    links.set(s, link);
  }
  // the day on the screen is marked in the line of days
  let now = null, asked = false;
  const mark = () => {
    asked = false;
    let cur = null;
    for (const s of links.keys()) if (s.getBoundingClientRect().top < innerHeight * 0.35) cur = s;
    if (innerHeight + scrollY > document.documentElement.scrollHeight - 4) cur = [...links.keys()].at(-1);
    if (cur === now) return;
    links.get(now)?.removeAttribute("aria-current");
    now = cur;
    const l = links.get(now), bar = $("days");
    l?.setAttribute("aria-current", "true");
    if (l) bar.scrollTo({ left: l.offsetLeft - bar.clientWidth / 2 + l.offsetWidth / 2, behavior: "instant" });
  };
  addEventListener("scroll", () => { if (!asked) { asked = true; requestAnimationFrame(mark); } }, { passive: true });
  mark();
}
open().catch((e) => { console.error(e); $("album").replaceChildren(el("p", { className: "wait" }, "Не получилось загрузить альбом. Обновите страницу.")); });
