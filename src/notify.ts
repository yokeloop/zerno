// A message to the photographer in Telegram when a long job is over. The bot of yokeloop/grain
// runs on dirac and holds the token; this side only hands it a note over ssh. A message that
// does not get through is one line in the terminal and never the end of the job itself.

import { spawnSync } from "node:child_process";

export interface Note {
  title: string;
  text?: string;
  /** public address of a JPEG */
  photo?: string;
  button?: string;
  url?: string;
}

export type Deliver = (json: string) => { status: number | null; stderr: string };

const overSsh: Deliver = (input) => {
  const host = process.env.GRAIN_BOT_SSH || "mrbzzz@100.92.178.47", port = process.env.GRAIN_BOT_SSH_PORT || "49222";
  const r = spawnSync("ssh", ["-p", port, "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", host, ".local/bin/grain-bot notify"], { input, encoding: "utf8", timeout: 60_000 });
  return { status: r.status, stderr: r.stderr || r.error?.message || "" };
};

export function notify(n: Note, deliver: Deliver = overSsh): boolean {
  if (deliver === overSsh && process.env.ZERNO_NOTIFY === "off") return false;
  const r = deliver(JSON.stringify(n));
  if (r.status !== 0) console.error(`Telegram was not told: ${r.stderr.trim().split("\n").at(-1) || `exit ${r.status}`}`);
  return r.status === 0;
}

/** A reason a person can read; the output of a program stays in the terminal. */
function why(e: unknown): string {
  const m = String((e as Error)?.message ?? e).trim();
  return m && m.length <= 160 && !/\n|\/|^Command failed|^zerno:/.test(m) ? m : "Something broke on the laptop. Ask the agent, the details are in the terminal.";
}

/** Runs a job and tells how it ended; `done` returns null when the end is not worth a message. */
export async function told<T>(job: string, run: () => Promise<T>, done: (result: T, minutes: number) => Note | null, deliver?: Deliver): Promise<T> {
  const from = Date.now();
  let result: T;
  try {
    result = await run();
  } catch (e) {
    notify({ title: `${job} stopped`, text: why(e) }, deliver);
    throw e;
  }
  const n = done(result, (Date.now() - from) / 60_000);
  if (n) notify(n, deliver);
  return result;
}
