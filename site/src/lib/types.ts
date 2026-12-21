export type Flag = -1 | 0 | 1;

export interface Edit {
  turn: number;
  angle: number;
  crop: { l: number; t: number; r: number; b: number } | null;
  exposure: number;
  contrast: number;
  saturation: number;
}

export const NO_EDIT: Edit = { turn: 0, angle: 0, crop: null, exposure: 0, contrast: 0, saturation: 0 };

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
  edit_state: "pending" | "applied" | null;
  rv: string | null;
}

export interface Summary {
  slug: string;
  title: string;
  note: string;
  created: string;
  frames: number;
  picked: number;
  rejected: number;
  decided: number;
}
