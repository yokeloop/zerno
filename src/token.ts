// The long-lived Instagram token: days left by IG_TOKEN_EXPIRES_AT, whether
// it is time to refresh, and the refresh itself with ig.env rewritten through
// a temporary file (mode 600). The token value is never printed.

import { readFileSync } from "node:fs";
import { updateEnvText, writeEnvAtomic, type IgConfig } from "./config.ts";
import { refreshToken, type Ig } from "./instagram.ts";

export const REFRESH_DAYS = 10;

export function daysLeft(expiresAt: string, at = new Date()): number {
  return Math.floor((Date.parse(expiresAt) - at.getTime()) / 86_400_000);
}

// an unknown or unreadable expiry is refreshed too: the refresh writes the date
export function needsRefresh(cfg: IgConfig, at = new Date(), days = REFRESH_DAYS): boolean {
  if (!cfg.tokenExpiresAt || Number.isNaN(Date.parse(cfg.tokenExpiresAt))) return true;
  return Date.parse(cfg.tokenExpiresAt) - at.getTime() <= days * 86_400_000;
}

export async function refreshAndSave(ig: Ig, at = new Date()): Promise<string> {
  const { token, expiresIn } = await refreshToken(ig);
  const expiresAt = new Date(at.getTime() + expiresIn * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
  writeEnvAtomic(ig.cfg.file, updateEnvText(readFileSync(ig.cfg.file, "utf8"), { IG_TOKEN: token, IG_TOKEN_EXPIRES_AT: expiresAt }));
  ig.cfg.token = token;
  ig.cfg.tokenExpiresAt = expiresAt;
  return expiresAt;
}

export async function refreshBeforeTick(ig: Ig, dryRun: boolean, out: (m: string) => void, refresh: (ig: Ig) => Promise<string> = refreshAndSave): Promise<boolean> {
  if (!needsRefresh(ig.cfg)) return true;
  const why = ig.cfg.tokenExpiresAt ? `days left: ${daysLeft(ig.cfg.tokenExpiresAt)}` : "expiry unknown";
  if (dryRun) {
    out(`  token: due for refresh (${why}); --dry-run does not refresh`);
    return true;
  }
  try {
    out(`  token refreshed until ${await refresh(ig)} (was: ${why})`);
    return true;
  } catch (e) {
    out(`  token not refreshed: ${(e as Error).message}`);
    return false;
  }
}
