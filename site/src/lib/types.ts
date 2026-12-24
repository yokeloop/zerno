export type Flag = -1 | 0 | 1;

export { NO_EDIT, type Edit } from "../../../src/site/edit";
import type { Base, Edit } from "../../../src/site/edit";

export interface Frame {
  id: number;
  pos: number;
  captured: string;
  file: string;
  place: string;
  note: string;
  group: number | null;
  w: number;
  h: number;
  v: string;
  flag: Flag;
  stars: number;
  decided: string | null;
  edit: Edit | null;
  /** when the edit was saved */
  edited?: string | null;
  /** when a frame of the selection first wore these settings */
  since?: string | null;
  edit_state: "pending" | "applied" | null;
  rv: string | null;
  /** the frame's start in OmaRAW's units: what the base copy was rendered with */
  start: Base | null;
  /** ISO, lens, aperture, shutter and the camera's film, one line */
  shot: string | null;
}

export interface Summary {
  slug: string;
  title: string;
  note: string;
  created: string;
  /** "original": frames keep the camera's format, no 4:5 crop to start with */
  format: "original" | null;
  frames: number;
  picked: number;
  rejected: number;
  decided: number;
  done: string | null;
  posts: { published: number; queued: number; approved: number; draft: number } | null;
  page: { url: string; locked: boolean; date: string } | null;
  covers?: Pick<Frame, "id" | "v" | "w" | "h" | "edit" | "edit_state" | "rv">[];
}

export interface Step {
  n: number;
  label: string;
  at: string;
  edit: Edit;
}

export interface Version {
  rv: string;
  at: string;
  edit: Edit;
}

export interface AgentItem {
  id: number;
  at: string;
  done: string | null;
  file: string;
  v: string;
  sel: string;
  rv: string | null;
}

export interface AgentStatus {
  waiting: AgentItem[];
  done: AgentItem[];
}
