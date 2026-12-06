// Where import reads and writes: the RAW root, the state file of an
// unfinished run, the catalog backups.

import { homedir } from "node:os";
import { dirname, join } from "node:path";

export function destRoot(): string {
  return process.env.RAW_SYNC_DEST || join(homedir(), "Pictures/RAW");
}

export function statePath(): string {
  const base = process.env.ZERNO_STATE || join(process.env.XDG_STATE_HOME || join(homedir(), ".local/state"), "zerno");
  return join(base, "import-pending.json");
}

const pad = (n: number) => String(n).padStart(2, "0");

/** `<folder of the catalog>/backups/catalog-pre-import-<YYYYMMDD>-<HHMM>.db`, local time. */
export function backupPath(catalog: string, now: Date): string {
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  return join(dirname(catalog), "backups", `catalog-pre-import-${stamp}.db`);
}
