// What the subcommands of zerno series need from the outside; src/cli.ts gives
// the real ones, a test gives its own.

import type { FrameInfo, Report } from "../checks.ts";
import type { Post } from "../post.ts";
import type { Catalog } from "./catalog.ts";
import type { SitePicks } from "./picks.ts";

export interface SeriesDeps {
  catalog: Catalog;
  root: string;
  /** magick, montage */
  exec: (cmd: string, args: string[]) => void;
  /** identify of src/checks.ts */
  identify: (dir: string, name: string) => FrameInfo;
  /** the dates that already have a post */
  taken: () => Promise<string[]>;
  /** checkPost of src/checks.ts */
  check: (dir: string, post: Post, caption: string) => Report;
  now: () => Date;
  out: (line: string) => void;
  /** the picks on the review site, as of the last zerno site pull */
  site?: SitePicks;
}
