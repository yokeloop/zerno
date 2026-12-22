// The series and their posts on the page. What the photographer types or moves shows at once
// and waits in `dirty` (kept in localStorage) until the site has it; writes go out one after
// another, and an approval goes only after everything before it was saved.
import type { PostFrame, Published, Series, SeriesPost } from "../../../src/site/compose";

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

export const pub = $state<{ series: Series[] | null; published: Published[]; error: string; offline: boolean; dirty: Record<string, Change>; held: { slug: string; n: number; id: number } | null }>({
  series: null, published: [], error: "", offline: false, dirty: stored(), held: null,
});

const keep = () => localStorage.setItem(KEY, JSON.stringify(pub.dirty));

class Refusal extends Error {}

async function call(method: string, path: string, body?: unknown): Promise<any> {
  const r = await fetch(path, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (r.ok) return r.json();
  const text = (await r.json().catch(() => ({}))).error ?? `${r.status}`;
  throw r.status >= 500 ? new Error(text) : new Refusal(text);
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
/** The timer looks every ten minutes: 16:27 is 16:20. */
export const tenMinutes = (t: string): string => `${t.slice(0, 4)}0`;
