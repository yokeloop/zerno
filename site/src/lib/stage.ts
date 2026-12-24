// Where a selection stands, for the sidebar and the library: still to be sorted, finished
// (the agent may take its picks), made into posts, published whole.
import type { Summary } from "./types";

export type Stage = "sort" | "ready" | "posts" | "published";
export const STAGES: { key: Stage; label: string }[] = [
  { key: "sort", label: "To sort" },
  { key: "ready", label: "Ready for posts" },
  { key: "posts", label: "In posts" },
  { key: "published", label: "Published" },
];

export const left = (s: Summary): number => s.frames - s.picked - s.rejected;
export const started = (s: Summary): boolean => s.picked + s.rejected > 0;

export function stageOf(s: Summary): Stage {
  if (s.page) return "published";
  if (s.posts) return s.posts.queued || s.posts.approved || s.posts.draft ? "posts" : "published";
  return s.done ? "ready" : "sort";
}

/** The word next to a selection: how much is left, or how its posts are doing. */
export function stageNote(s: Summary): string {
  if (s.page) return `page · ${new Date(s.page.date).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}`;
  const p = s.posts;
  if (p) {
    const all = p.published + p.queued + p.approved + p.draft;
    return p.draft ? (p.draft === all ? `${all} draft` : `${p.draft} of ${all} draft`) : p.approved ? `${p.approved} approved` : p.queued ? (p.published ? `${p.published} of ${all} out` : `${all} queued`) : `${all} out`;
  }
  return s.done ? `${s.picked} picked` : started(s) ? (left(s) ? `${left(s)} left` : "all marked") : `${s.frames} new`;
}

/** The selections by stage; those already begun stand first among the ones to sort. */
export function byStage(list: Summary[]): { key: Stage; label: string; list: Summary[] }[] {
  return STAGES.map((g) => {
    const l = list.filter((s) => stageOf(s) === g.key);
    return { ...g, list: g.key === "sort" ? [...l.filter(started), ...l.filter((s) => !started(s))] : l };
  }).filter((g) => g.list.length);
}
