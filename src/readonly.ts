// upload, approve, schedule and unschedule run and write to the bucket and to
// post.json; pull runs and writes the local post.json. new, preview, publish and
// tick without --dry-run and refresh-token without --check refuse before a
// config file is read. No flag and no environment variable lifts it.

export const OFF =
  "zerno queues posts and does not publish them: publishing runs from the dotfiles timer photo-post-tick.timer on dirac until the artist switches it over, and new and preview stay off until then";

const WRITES = ["new", "preview"];

export function refusal(cmd: string, opts: { dryRun: boolean; check: boolean }): string | null {
  let what: string | null = null;
  if (WRITES.includes(cmd)) what = cmd;
  else if ((cmd === "publish" || cmd === "tick") && !opts.dryRun) what = `${cmd} without --dry-run`;
  else if (cmd === "refresh-token" && !opts.check) what = "refresh-token without --check";
  return what ? `${what} is off — ${OFF}` : null;
}
