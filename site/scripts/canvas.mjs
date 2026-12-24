// The canvas from the live page: every screen of grain, laid out by a real browser, written as an
// artboard (.dc.html) with its text and boxes as plain markup in inline styles, so the canvas and
// the site cannot drift apart.
//   node site/scripts/canvas.mjs <base url> <out dir>
// needs playwright-core (PLAYWRIGHT=<its folder>) and a Chromium. Pictures go to <out>/img, their
// list to <out>/images.json; upload them, then `node site/scripts/canvas.mjs --urls <out> <map.json>`
// puts the uploaded addresses in place. Only looks at the site: it presses nothing that writes.
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

/** name → [title, path, width, height, what to do before the shot]. The selection and the posts are examples. */
export const SCREENS = {
  Main: ["Phone · Frame: decide and edit", "/s/{sel}?f={frame}", 390, 844],
  PStrip: ["Phone · Frame, the strip of frames switched on", "/s/{sel}?f={frame}", 390, 844, async (p) => p.click(".count")],
  PMixer: ["Phone · Color Mixer, inside Color", "/s/{sel}?f={frame}", 390, 844, async (p) => (await p.click('.ptabs button:has-text("Color")'), await p.click('.phead button:has-text("Mixer")'))],
  PCurve: ["Phone · Curve, inside Light", "/s/{sel}?f={frame}", 390, 844, async (p) => p.click('.phead button:has-text("Curve")')],
  PCalib: ["Phone · Calibration, inside Color", "/s/{sel}?f={frame}", 390, 844, async (p) => (await p.click('.ptabs button:has-text("Color")'), await p.click('.phead button:has-text("Calibration")'))],
  PIcons: ["Phone · The panel put away", "/s/{sel}?f={frame}", 390, 844, async (p) => p.click('.ptabs button:has-text("Light")')],
  Filters: ["Phone · Filters", "/s/{sel}?f={frame}", 390, 844, async (p) => (await p.click('.ptabs button:has-text("Filters")'), await p.waitForTimeout(3500))],
  Crop: ["Phone · Crop", "/s/{sel}?f={frame}", 390, 844, async (p) => (await p.click(".cropbtn"), await p.waitForTimeout(600))],
  Presets: ["Phone · Presets", "/s/{sel}?f={frame}", 390, 844, async (p) => (await p.click('.ptabs button:has-text("Presets")'), await p.waitForTimeout(3500))],
  DeskEdit: ["Desktop · Frame: decide and edit", "/s/{sel}?f={frame}", 1440, 900, async (p) => p.waitForTimeout(3000)],
  DeskFilters: ["Desktop · Frame, the filters", "/s/{sel}?f={frame}", 1440, 900, async (p) => (await p.click('.right .seg button:has-text("Filters")'), await p.waitForTimeout(4000))],
  DeskEditWide: ["Large display · Frame", "/s/{sel}?f={frame}", 2560, 1330, async (p) => p.waitForTimeout(3000)],
  PShell: ["Phone · Library", "/", 390, 844],
  PGrid: ["Phone · Selection", "/s/{sel}", 390, 844],
  DLibrary: ["Desktop · Library", "/", 1440, 900],
  DShell: ["Desktop · Selection", "/s/{sel}", 1440, 900],
  DGridWide: ["Large display · Selection", "/s/{sel}", 2560, 1330],
  PAlbums: ["Phone · Albums", "/albums", 390, 844],
  PSeries: ["Phone · Series", "/albums/{series}", 390, 844],
  PCompose: ["Phone · Post", "/albums/{series}/1", 390, 844],
  PCalendar: ["Phone · Post, the calendar open", "/albums/{series}/1", 390, 844, async (p) => (await p.click(".when"), await p.evaluate(() => scrollTo(0, document.querySelector(".when").getBoundingClientRect().top + scrollY - 60)))],
  PPreview: ["Phone · Preview as on Instagram", "/albums/{series}/1/preview", 390, 844],
  PQueue: ["Phone · Queue", "/queue", 390, 844],
  DSeries: ["Desktop · Series", "/albums/{series}", 1440, 900],
  DCompose: ["Desktop · Post", "/albums/{series}/1", 1440, 900],
  DComposeWide: ["Large display · Post", "/albums/{series}/1", 2560, 1330],
  // the door: only against a site that does not know this token (a trial server), else grain opens
  LAsk: ["Log in", "/", 390, 844],
  LNumber: ["Log in, the number", "/", 390, 844, async (p) => (await p.click(".go"), await p.waitForSelector("circle.beat"), await p.waitForTimeout(900))],
  LOver: ["Log in, the time ran out", "/", 390, 844, async (p) => (await p.route("**/poll", (r) => r.fulfill({ json: { state: "gone" } })), await p.click(".go"), await p.waitForSelector('h1:has-text("over")'), await p.waitForTimeout(700))],
  DNumber: ["Log in on the desktop, the number", "/", 1440, 900, async (p) => (await p.click(".go"), await p.waitForSelector("circle.beat"), await p.waitForTimeout(900))],
  DQueue: ["Desktop · Queue", "/queue", 1440, 900],
};

/** Runs in the page: what is on the screen as nested boxes with inline styles. */
function snapshot() {
  const W = innerWidth, H = innerHeight, images = {};
  const DEF = { "background-color": "rgba(0, 0, 0, 0)", "background-image": "none", "box-shadow": "none", "letter-spacing": "normal", "text-align": "start", "text-transform": "none", "text-overflow": "clip", opacity: "1", "object-fit": "fill", "z-index": "auto", "clip-path": "none", "text-shadow": "none", "font-variant-numeric": "normal", "border-radius": "0px" };
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/\{\{/g, "{ {");
  const pic = (src) => ((images[src] ??= Object.keys(images).length), `@@${images[src]}@@`);
  const px = (v) => `${Math.round(v * 100) / 100}px`;
  const INHERIT = ["color", "font-size", "font-weight", "line-height", "letter-spacing", "text-align", "text-transform", "white-space", "font-variant-numeric"];
  // every box is placed where the browser put it; text keeps its own box and may be retyped
  function box(el, up, ox, oy) {
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") return "";
    if (cs.display === "contents") return [...el.children].map((c) => box(c, up, ox, oy)).join("");
    const r = el.getBoundingClientRect();
    // a page fixed over everything leaves the box around it empty
    if (el.children.length && (!r.width || !r.height)) return [...el.children].map((c) => box(c, up, ox, oy)).join("");
    if (r.bottom <= 0 || r.top >= H || r.right <= 0 || r.left >= W || (!r.width && !r.height)) return "";
    const tag = el.tagName.toLowerCase();
    if (tag === "option" || tag === "script" || tag === "style") return "";
    const bw = (k) => parseFloat(cs[`border${k}Width`]) || 0;
    let s = `position: absolute; left: ${px(r.left - ox)}; top: ${px(r.top - oy)}; width: ${px(r.width)}; height: ${px(r.height)}; box-sizing: border-box${tag === "button" ? "; border: 0; background: none" : ""}`;
    for (const k of ["border-top", "border-right", "border-bottom", "border-left", "border-radius", "background-color", "background-image", "box-shadow", "opacity", "object-fit", "clip-path", "text-shadow", "text-overflow"]) {
      const v = cs.getPropertyValue(k);
      if (v && v !== DEF[k] && !v.startsWith("0px none") && !/^0px/.test(k.startsWith("border-") && k !== "border-radius" ? v : "x")) s += `; ${k}: ${v.replace(/"/g, "'")}`;
    }
    if (cs.overflowX !== "visible" || cs.overflowY !== "visible") s += "; overflow: hidden";
    // a button takes nothing of its text from around it
    if (tag === "button") up = null;
    for (const k of INHERIT) { const v = cs.getPropertyValue(k); if (!up || up.getPropertyValue(k) !== v) s += `; ${k}: ${v}`; }
    const label = el.getAttribute("aria-label");
    const a = label ? ` aria-label="${esc(label)}"` : "";
    if (tag === "img") return el.complete && el.naturalWidth ? `<img src="${pic(el.currentSrc || el.src)}" alt="" style="${s}">` : "";
    if (tag === "canvas") return `<img src="${pic(el.toDataURL("image/jpeg", 0.85))}" alt="" style="${s}">`;
    if (tag === "svg") {
      const c = el.cloneNode(true), from = [el, ...el.querySelectorAll("*")], to = [c, ...c.querySelectorAll("*")];
      from.forEach((f, i) => { const q = getComputedStyle(f); to[i].removeAttribute("class"); if (i) for (const k of ["fill", "stroke"]) to[i].setAttribute(k, q[k]); });
      c.setAttribute("style", `${s}; overflow: visible; fill: ${cs.fill}; stroke: ${cs.stroke}`);
      return c.outerHTML.replace(/\{\{/g, "{ {");
    }
    const ix = r.left + bw("Left"), iy = r.top + bw("Top");
    let inner = "";
    const text = (str, rc) => `<span style="position: absolute; left: ${px(rc.left - ix)}; top: ${px(rc.top - iy)}; width: ${px(Math.min(rc.width + 1, 4000))}; ${rc.lines > 1 ? "" : "white-space: nowrap; "}display: block">${esc(str)}</span>`;
    if (tag === "input" && el.type === "range") {
      const t = (Number(el.value) - Number(el.min)) / (Number(el.max) - Number(el.min)), mid = r.height / 2, th = el.closest(".line") ? 24 : 12;
      inner = `<span style="position: absolute; left: 0px; top: ${px(mid - 1.5)}; width: ${px(r.width)}; height: 3px; border-radius: 2px; background: ${cs.getPropertyValue("--trk") || "#3a3a3a"}"></span><span style="position: absolute; left: ${px(t * (r.width - th))}; top: ${px(mid - th / 2)}; width: ${th}px; height: ${th}px; border-radius: 50%; background: #d9d9d9; box-shadow: 0 0 0 ${th / 8 + .5}px #000"></span>`;
    } else if (tag === "input" || tag === "textarea" || tag === "select") {
      const v = tag === "select" ? el.selectedOptions[0]?.text ?? "" : el.value || el.placeholder;
      const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.25;
      const top = tag === "textarea" ? parseFloat(cs.paddingTop) : (r.height - lh) / 2 - bw("Top");
      inner = `<span style="position: absolute; left: ${px(parseFloat(cs.paddingLeft))}; right: ${px(parseFloat(cs.paddingRight))}; top: ${px(top)}; display: block; white-space: pre-line; line-height: ${px(lh)}; text-align: ${tag === "select" ? "center" : cs.textAlign}${el.value ? "" : "; opacity: .6"}">${esc(v)}</span>`;
    } else
      for (const n of el.childNodes) {
        if (n.nodeType === 1) inner += box(n, cs, ix, iy);
        else if (n.nodeType === 3 && n.data.trim()) {
          const g = document.createRange();
          g.selectNodeContents(n);
          const rc = g.getBoundingClientRect();
          if (!rc.width || rc.bottom <= 0 || rc.top >= H) continue;
          const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2, lines = Math.max(1, Math.round(rc.height / lh));
          const pad = lines === 1 ? (lh - rc.height) / 2 : 0;
          inner += text(cs.whiteSpace.startsWith("pre") ? n.data : n.data.replace(/\s+/g, " ").trim(), { left: rc.left, top: rc.top - pad, width: rc.width, lines });
        }
      }
    for (const [p, at] of [["::before", 0], ["::after", 1]]) {
      const q = getComputedStyle(el, p);
      if (q.content === "none" || q.content === "normal" || q.position !== "absolute") continue;
      const b = q.boxShadow !== "none" ? `; box-shadow: ${q.boxShadow}` : "", bd = parseFloat(q.borderTopWidth) ? `; border: ${q.borderTop}` : "", bg = q.backgroundColor !== "rgba(0, 0, 0, 0)" ? `; background: ${q.backgroundColor}` : "";
      if (b || bd || bg) inner += `<span aria-hidden="true" style="position: absolute; left: ${q.left}; top: ${q.top}; width: ${q.width}; height: ${q.height}; box-sizing: border-box; border-radius: ${q.borderRadius}${b}${bd}${bg}"></span>`;
    }
    // a paragraph may not hold the boxes of what stands in it
    const t = tag === "button" ? "button" : tag === "p" && el.children.length ? "div" : /^h[1-6]$|^p$|^nav$|^main$|^aside$|^header$|^footer$/.test(tag) ? tag : "div";
    if (t === "button") s += "; padding: 0; font-family: inherit";
    else if (/^h|^p$/.test(t)) s += "; margin: 0";
    return `<${t}${a} style="${s}">${inner}</${t}>`;
  }
  const html = [...document.querySelector("#app, body").children].map((c) => box(c, null, 0, 0)).join("\n");
  return { html, images: Object.keys(images) };
}

const page = (title, w, h, body) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${title}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
body{margin:0}
</style>
</helmet>
<div style="position: relative; width: ${w}px; height: ${h}px; overflow: hidden; background: #000000; color: #ececec; font-family: Inter, system-ui, sans-serif">
${body}
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":${w},"height":${h}}}'>
class Component extends DCLogic {
  renderVals() { return {}; }
}
</script>
</body>
</html>
`;

async function capture(base, out) {
  const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? "playwright-core");
  const vars = { sel: process.env.SEL ?? "yazyk-goroda", frame: process.env.FRAME ?? "1984", series: process.env.SERIES ?? "beware-bike" };
  mkdirSync(join(out, "img"), { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  // the site asks for a login since 2026-12-24: the agent's token stands for one
  const token = readFileSync(join(process.env.HOME, ".config/zerno/site.env"), "utf8").match(/^ZERNO_SITE_TOKEN=(.+)$/m)[1].trim();
  const seen = {}, done = {};
  const only = process.env.ONLY?.split(",");
  await Promise.all(
    Object.entries(SCREENS).filter(([n]) => !only || only.includes(n)).map(async ([name, [title, path, w, h, before]]) => {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 900, isMobile: w < 900, reducedMotion: "reduce", extraHTTPHeaders: { authorization: `Bearer ${token}` } });
      const p = await ctx.newPage();
      await p.goto(base + path.replace(/\{(\w+)\}/g, (_, k) => vars[k]), { waitUntil: "networkidle" });
      await p.waitForTimeout(1200);
      await before?.(p);
      await p.waitForTimeout(900);
      let { html, images } = await p.evaluate(snapshot);
      for (const [i, src] of images.entries()) {
        let file = seen[src];
        if (!file) {
          const buf = src.startsWith("data:") ? Buffer.from(src.split(",")[1], "base64") : Buffer.from(await (await ctx.request.get(src)).body());
          const ext = src.startsWith("data:image/png") || /\.png/.test(src) ? "png" : "jpg";
          file = seen[src] = `${createHash("sha1").update(buf).digest("hex").slice(0, 12)}.${ext}`;
          writeFileSync(join(out, "img", file), buf);
        }
        html = html.replaceAll(`@@${i}@@`, `img/${file}`);
      }
      writeFileSync(join(out, `${name}.dc.html`), page(title, w, h, html));
      await p.screenshot({ path: join(out, `${name}.site.jpg`), type: "jpeg", quality: 80 });
      done[name] = { title, w, h };
      await ctx.close();
    }),
  );
  await browser.close();
  writeFileSync(join(out, "screens.json"), JSON.stringify(done, null, 1));
  console.log(`${Object.keys(done).length} screens, ${readdirSync(join(out, "img")).length} pictures in ${out}`);
}

if (process.argv[2] === "--urls") {
  const [, , , out, map] = process.argv, urls = JSON.parse(readFileSync(map, "utf8"));
  for (const f of readdirSync(out).filter((x) => x.endsWith(".dc.html"))) {
    const s = readFileSync(join(out, f), "utf8").replace(/img\/([0-9a-f]{12}\.\w+)/g, (m, k) => urls[k] ?? m);
    writeFileSync(join(out, f), s);
    if (/"img\//.test(s)) console.log(`${f}: pictures without an address`);
  }
} else await capture(process.argv[2], process.argv[3]);
