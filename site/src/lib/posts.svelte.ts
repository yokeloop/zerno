// The series and their posts on the page. What the photographer types or moves shows at once
// and waits in `dirty` (kept in localStorage) until the site has it; writes go out one after
// another, and an approval goes only after everything before it was saved.
import { ask } from "./api.svelte";
import { nn, type PageOut, type PostFrame, type PostState, type Published, type Series, type SeriesPost } from "../../../src/site/compose";

export type { PostFrame, Published, Series, SeriesPost };
export type Change = { name?: string; caption?: string; place?: string; tags?: string[]; frames?: number[]; date?: string | null; time?: string };

const KEY = "zerno-posts-1";
const stored = (): Record<string, Change> => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "{}");
  } catch {
    return {};
  }
};

export const pub = $state<{ series: Series[] | null; published: Published[]; pages: PageOut[]; error: string; offline: boolean; dirty: Record<string, Change>; held: { slug: string; n: number; id: number } | null }>({
  series: null, published: [], pages: [], error: "", offline: false, dirty: stored(), held: null,
});

const keep = () => localStorage.setItem(KEY, JSON.stringify(pub.dirty));

class Refusal extends Error {}

async function call(method: string, path: string, body?: unknown): Promise<any> {
  const r = await ask(path, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (r.ok) return r.json();
  const text = (await r.json().catch(() => ({}))).error ?? `${r.status}`;
  throw r.status >= 500 || r.status === 401 ? new Error(text) : new Refusal(text);
}

const land = (s: Series) => {
  if (pub.series) pub.series = pub.series.map((x) => (x.slug === s.slug ? s : x));
};

let asked = 0;
export async function loadSeries(): Promise<void> {
  const mine = ++asked;
  try {
    const got = await call("GET", "/api/series");
    if (mine !== asked) return;
    pub.series = got.series;
    pub.published = got.published;
    pub.pages = got.pages ?? [];
    pub.offline = false;
    if (Object.keys(pub.dirty).length) void save();
  } catch {
    pub.offline = true;
  }
}

/** The post as the photographer sees it: the site's copy with the unsaved changes over it. */
export function shown(slug: string, p: SeriesPost): SeriesPost {
  const d = pub.dirty[`${slug}/${p.n}`];
  if (!d) return p;
  const { frames, date, ...texts } = d;
  const order = frames?.map((id) => p.frames.find((f) => f.id === id));
  return { ...p, ...texts, date: date === undefined ? p.date : date, plan: date ?? p.plan, frames: order && order.every((f) => f) ? (order as PostFrame[]) : p.frames, state: "draft" };
}

export const srcOf = (f: PostFrame, size: "s" | "m"): string => (f.rv ? `/img/${f.id}-${size === "s" ? "rs" : "r"}-${f.rv}.jpg` : `/img/${f.id}-${size}.jpg?v=${f.v}`);

let chain: Promise<unknown> = Promise.resolve();
let timer: ReturnType<typeof setTimeout> | undefined;

/** One write after another; a refusal is told and the site's own state is loaded again. */
function line<T>(work: () => Promise<T>): Promise<T> {
  const run = chain.then(work);
  chain = run.catch(() => {});
  return run;
}

async function saveNow(): Promise<boolean> {
  for (const key of Object.keys(pub.dirty)) {
    const sent = $state.snapshot(pub.dirty[key]) as Change;
    try {
      land(await call("PUT", `/api/series/${key}`, sent));
      pub.offline = false;
    } catch (e) {
      if (!(e instanceof Refusal)) {
        pub.offline = true;
        clearTimeout(timer);
        timer = setTimeout(() => save(), 5000);
        return false;
      }
      pub.error = e.message;
      delete pub.dirty[key];
      keep();
      await loadSeries();
      return false;
    }
    // what was typed while the answer was on its way stays
    const now = pub.dirty[key];
    if (now) {
      for (const k of Object.keys(sent) as (keyof Change)[]) if (JSON.stringify(now[k]) === JSON.stringify(sent[k])) delete now[k];
      if (!Object.keys(now).length) delete pub.dirty[key];
    }
    keep();
  }
  return true;
}
export function save(): Promise<boolean> {
  clearTimeout(timer);
  return line(saveNow);
}

export function change(slug: string, n: number, c: Change, wait = 0): void {
  const key = `${slug}/${n}`;
  pub.dirty[key] = { ...pub.dirty[key], ...c };
  pub.error = "";
  keep();
  clearTimeout(timer);
  if (wait) timer = setTimeout(() => save(), wait);
  else void save();
}

/** Approve, swap, move and the rest: after the unsaved changes, on what the site then has. */
export async function act(slug: string, path: string, body: (s: Series) => object = () => ({})): Promise<boolean> {
  pub.error = "";
  if (!(await save())) {
    pub.error ||= "The site does not answer: nothing was sent";
    return false;
  }
  return line(async () => {
    try {
      land(await call("POST", `/api/series/${slug}/${path}`, body(pub.series!.find((s) => s.slug === slug)!)));
      return true;
    } catch (e) {
      pub.error = e instanceof Refusal ? e.message : "The site does not answer: nothing was sent";
      if (e instanceof Refusal) await loadSeries();
      return false;
    }
  });
}

const DAY = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
export const dayName = (d: string): string => DAY.format(new Date(d));
/** "Wed, 23 Dec, 16:20" */
export const whenName = (p: { plan: string; time: string }): string => `${dayName(p.plan)}, ${p.time}`;

/** A post on a day of the calendar. */
export interface DayItem {
  key: string;
  date: string;
  /** when it is set to go out, "" for a published one */
  time: string;
  /** when it really goes out: posts of one time leave ten minutes apart */
  out: string;
  label: string;
  state: PostState;
  /** the day is only proposed, the photographer has not chosen it */
  planned: boolean;
  src: string;
  slug: string;
  n: number;
  here: boolean;
  /** a page of its own opens at its address */
  url?: string;
}

const plus10 = (t: string): string => {
  const m = (Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) + 10) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

/** Every post of every series and what is out already, in the order it leaves. */
export function dayItems(slug = "", n = 0): DayItem[] {
  const list = (pub.series ?? []).flatMap((s) =>
    s.posts.map((x) => shown(s.slug, x)).filter((p) => p.state !== "published").map((p) => ({
      p, key: `${s.slug}/${p.n}`, date: p.plan, time: p.time, out: p.time, label: `${s.title} · ${nn(p.n)} · ${p.name || "Untitled"}`, state: p.state,
      planned: p.state === "draft" && !p.date, src: srcOf(p.frames[0], "s"), slug: s.slug, n: p.n, here: s.slug === slug && p.n === n,
    })),
  );
  // the folder number breaks a tie, as the publisher does it; posts not queued yet follow
  list.sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`) || (a.p.dir ?? "999").localeCompare(b.p.dir ?? "999"));
  for (let i = 1; i < list.length; i++) if (list[i].date === list[i - 1].date && list[i].out <= list[i - 1].out) list[i].out = plus10(list[i - 1].out);
  const past = pub.published.map((x): DayItem => ({ key: x.number, date: x.date, time: "", out: "", label: x.title, state: "published", planned: false, src: `/img/p${x.number}-s.jpg`, slug: "", n: 0, here: false }));
  for (const g of pub.pages) past.push({ key: `page/${g.slug}`, date: g.date, time: "", out: "", label: g.title, state: "published", planned: false, src: g.covers[0] ? srcOf(g.covers[0], "s") : "", slug: "", n: 0, here: false, url: g.url });
  return [...past, ...list.map(({ p, ...x }) => x)];
}

/** Now in Bangkok: ["2026-12-22", "14:31"]. */
export const bangkokNow = (at = Date.now()): [string, string] => {
  const t = new Date(at + 7 * 3_600_000).toISOString();
  return [t.slice(0, 10), t.slice(11, 16)];
};
/** The next ten-minute slot of today after `now`, null when the day has none left. */
export function nextSlot(now: string): string | null {
  const t = plus10(`${now.slice(0, 4)}0`);
  return t === "00:00" ? null : t;
}
/** Still in the queue an hour after its time: it went out and the agent has not told the site, or it did not. */
export const overdue = (p: { state: PostState; plan: string; time: string }, at = Date.now()): boolean => p.state === "queued" && at - Date.parse(`${p.plan}T${p.time}:00+07:00`) > 3_600_000;
export const addMonth = (m: string, d: number): string => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 + d, 1)).toISOString().slice(0, 7);
export const monthName = (m: string): string => new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${m}-01`));
/** The weeks of a month, Monday first, with the days around it that fill them. */
export function monthDays(m: string): string[] {
  const first = Date.parse(`${m}-01`), lead = (new Date(first).getUTCDay() + 6) % 7;
  const len = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).getUTCDate();
  return Array.from({ length: Math.ceil((lead + len) / 7) * 7 }, (_, i) => new Date(first + (i - lead) * 86_400_000).toISOString().slice(0, 10));
}
