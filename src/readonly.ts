// zerno is read-only until the artist switches publishing over from dotfiles
// after the series "Spectrum": a command that would write to the bucket, to
// Instagram or to the post folders refuses before it reads a config file.
// No flag and no environment variable lifts it.

export const READ_ONLY = "zerno is read-only; publishing runs from dotfiles until the artist switches it over after the series";

const WRITES = ["new", "upload", "preview", "approve", "schedule", "unschedule", "pull"];

export function refusal(cmd: string, opts: { dryRun: boolean; check: boolean }): string | null {
  let what: string | null = null;
  if (WRITES.includes(cmd)) what = cmd;
  else if ((cmd === "publish" || cmd === "tick") && !opts.dryRun) what = `${cmd} without --dry-run`;
  else if (cmd === "refresh-token" && !opts.check) what = "refresh-token without --check";
  return what ? `${what} is off — ${READ_ONLY}` : null;
}
