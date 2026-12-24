// Talking to the site. Decisions and edits go out at once; on a bad mobile link
// they wait in localStorage and go out again, oldest first, when the link is back.
import type { Edit, Frame, Step, Summary, Version } from "./types";

type Job = { kind: "decision"; id: number; body: { sel?: string; flag?: number; stars?: number } } | { kind: "edit"; id: number; body: { edit: Edit; label?: string } };

const KEY = "zerno-pending-3";
const load = (): Job[] => JSON.parse(localStorage.getItem(KEY) || "[]");
const save = (q: Job[]) => localStorage.setItem(KEY, JSON.stringify(q));

/** `out`: the site asks to log in; what waits to be sent stays and goes out after it. */
export const net = $state({ waiting: 0, offline: false, error: "", out: false });

/** fetch that notices the door has closed. */
export async function ask(path: string, init?: RequestInit): Promise<Response> {
  const r = await fetch(path, init);
  if (r.status === 401) {
    net.out = true;
    // an answer nobody reads keeps its connection
    r.clone().arrayBuffer().catch(() => {});
    r.body?.cancel().catch(() => {});
  }
  return r;
}

export async function get<T>(path: string): Promise<T> {
  const r = await ask(path);
  if (!r.ok) throw new Error(`${r.status} ${path}`);
  return r.json();
}

export const selections = () => get<Summary[]>("/api/selections");
export const selection = (slug: string) => get<{ summary: Summary; frames: Frame[] }>(`/api/selections/${slug}`);

/** The selection is finished: the agent may take its picks for posts. False opens it again. */
export async function finish(slug: string, done: boolean): Promise<Summary | null> {
  const r = await ask(`/api/selections/${slug}/done`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ done }) }).catch(() => null);
  if (!r?.ok) return (net.error = "The site did not take it, try again"), null;
  return r.json();
}

function put(job: Job) {
  let q = load();
  if (job.kind === "edit") {
    // every step goes to the history; a step not sent yet is kept, in order
  } else {
    // a later decision on the same field replaces the earlier one
    q = q.filter((j) => !(j.kind === "decision" && j.id === job.id && j.body.sel === job.body.sel && Object.keys(j.body).join() === Object.keys(job.body).join()));
  }
  q.push(job);
  save(q);
  net.waiting = q.length;
  flush();
}

/** A flag belongs to the frame in this selection; stars to the frame everywhere. */
export const decide = (sel: string, id: number, body: { flag?: number; stars?: number }) => put({ kind: "decision", id, body: { sel, ...body } });
export const saveEdit = (id: number, edit: Edit, label?: string) => put({ kind: "edit", id, body: { edit, label } });
export const history = (id: number) => get<{ steps: Step[]; versions: Version[] }>(`/api/history/${id}`);

let busy = false;
export async function flush(): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    for (let q = load(); q.length; q = load()) {
      const j = q[0];
      const r =
        j.kind === "decision"
          ? await ask("/api/decision", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: j.id, ...j.body }) })
          : await ask(`/api/edit/${j.id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(j.body) });
      if (r.status === 401) return void (busy = false);
      if (r.status >= 500) throw new Error(String(r.status));
      if (!r.ok) net.error = `refused: ${(await r.json().catch(() => ({}))).error ?? r.status}`;
      save(load().slice(1));
      net.waiting = load().length;
    }
    net.offline = false;
  } catch {
    net.offline = true;
    setTimeout(() => {
      busy = false;
      flush();
    }, 5000);
    return;
  }
  busy = false;
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => flush());
  net.waiting = load().length;
}
