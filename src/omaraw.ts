// The OmaRAW command line: every call is headless and names the catalog, the
// answer is one JSON object on stdout (/usr/share/doc/omaraw/cli.md). The
// refusals a command has to tell apart — omaraw that does not start, and an
// open OmaRAW window — are classes of their own; any other `ok: false` is a
// plain Error with OmaRAW's own text.

import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";

/** `omaraw` did not start or gave no JSON. */
export class OmarawDown extends Error {
  override name = "OmarawDown";
}

/** OmaRAW refused because a window is open. */
export class OmarawOpen extends Error {
  override name = "OmarawOpen";
}

export function catalogPath(): string {
  return process.env.ZERNO_CATALOG || join(homedir(), ".local/share/omaraw/catalog.db");
}

export type SpawnResult = { status: number | null; stdout: string; stderr: string; error?: Error };
export type Spawn = (cmd: string, args: string[], input?: string) => SpawnResult;

// No timeout: omaraw ends its own long runs.
export const realSpawn: Spawn = (cmd, args, input) => {
  const r = spawnSync(cmd, args, { input, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "", error: r.error };
};

export type Answer = Record<string, unknown>;

const firstLine = (s: string): string => s.split("\n").map((l) => l.trim()).find((l) => l !== "") ?? "";

const OPEN_WINDOW = "already open in another OmaRAW window";

export function readAnswer(r: SpawnResult): Answer {
  if (r.error) throw new OmarawDown(r.error.message);
  let answer: unknown;
  try {
    answer = JSON.parse(r.stdout);
  } catch {
    answer = null;
  }
  if (answer === null || typeof answer !== "object" || Array.isArray(answer))
    throw new OmarawDown(firstLine(r.stderr) || `no JSON answer, exit ${r.status}`);
  const a = answer as Answer;
  if (a.ok === false) {
    const error = String(a.error ?? "no error text");
    if (error.includes(OPEN_WINDOW)) throw new OmarawOpen(error);
    throw new Error(error);
  }
  return a;
}

export type Op = { op: string; args?: unknown[] | Record<string, unknown>; value?: unknown; photo?: number };

export interface Omaraw {
  catalog: string;
  run(args: string[], stdin?: string): Answer;
  apply(doc: { photo?: number; ops: Op[] }): Answer;
  inspect(photo: number, full?: boolean): Answer;
  /** `null` when omaraw starts, else the reason it does not. */
  starts(): string | null;
  /** An OmaRAW process is running. */
  running(): boolean;
}

export function openOmaraw(catalog: string = catalogPath(), spawn: Spawn = realSpawn): Omaraw {
  // Every call names the catalog: without --catalog OmaRAW opens the one it used last.
  const run = (args: string[], stdin?: string) => readAnswer(spawn("omaraw", ["--headless", "--catalog", catalog, ...args], stdin));
  return {
    catalog,
    run,
    apply: (doc) => run(["apply", "-"], JSON.stringify(doc)),
    inspect: (photo, full = false) => run(["inspect", "--photo", String(photo), ...(full ? ["--full"] : [])]),
    starts: () => {
      // `omaraw skill` opens no catalog.
      const r = spawn("omaraw", ["skill"]);
      if (r.error) return r.error.message;
      if (r.status === 0) {
        try {
          const a = JSON.parse(r.stdout);
          if (a !== null && typeof a === "object" && !Array.isArray(a)) return null;
        } catch {
          // falls through to the reason below
        }
      }
      return firstLine(r.stderr) || `exit ${r.status}`;
    },
    running: () => spawn("pgrep", ["-x", "omaraw"]).status === 0,
  };
}

/**
 * The value of one control in an `inspect --photo <id> --full` answer: in
 * `develop.params`, and for `exposure.compensate_exposure_bias`, which that list
 * leaves out, in `develop.state.toolState.denoiseExposureParams`
 * (docs/omaraw-calls.md, section 2).
 */
export function readParam(answer: Answer, op: string, field: string): number | undefined {
  const develop = answer.develop as { params?: unknown; state?: { toolState?: { denoiseExposureParams?: unknown } } } | undefined;
  const list = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
  const all = [...list(develop?.params), ...list(develop?.state?.toolState?.denoiseExposureParams)];
  const p = all.find((x) => x.op === op && x.field === field);
  return typeof p?.value === "number" ? p.value : undefined;
}

/** The one line a command prints for the two refusals; `null` for any other error. */
export function stopLine(e: unknown, changed: boolean): string | null {
  if (e instanceof OmarawOpen) return `OmaRAW is open — close OmaRAW and run the command again${changed ? "" : "; nothing was changed"}`;
  if (e instanceof OmarawDown)
    return `omaraw does not start (${e.message}); reinstall the omaraw package and run the command again${changed ? "" : " — nothing was changed"}`;
  return null;
}

/** Throws OmarawDown when omaraw does not start, then OmarawOpen when it is running. No retry, no wait. */
export function preflight(o: Omaraw): void {
  const reason = o.starts();
  if (reason !== null) throw new OmarawDown(reason);
  if (o.running()) throw new OmarawOpen("an OmaRAW process is running");
}
