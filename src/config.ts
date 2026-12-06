// Where things live and the two KEY=VALUE files with the secrets
// (~/.config/photo-post/s3.env, ig.env, mode 600). Values are never printed:
// errors name the key and the file only.

import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export type Env = Record<string, string>;

export function configDir(env: NodeJS.ProcessEnv = process.env): string {
  return env.PHOTO_POST_CONFIG || join(homedir(), ".config", "photo-post");
}

export function postsRoot(env: NodeJS.ProcessEnv = process.env): string {
  return env.PHOTO_POST_ROOT || join(homedir(), "Pictures", "export", "instagram");
}

export function bucketPrefix(env: NodeJS.ProcessEnv = process.env): string {
  return (env.PHOTO_POST_PREFIX || "posts").replace(/^\/+|\/+$/g, "");
}

export function parseEnv(text: string): Env {
  const out: Env = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let value = m[2];
    if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.at(-1) === value[0]) value = value.slice(1, -1);
    out[m[1]] = value;
  }
  return out;
}

// Replace or append KEY=VALUE lines, keeping every other line and its order.
export function updateEnvText(text: string, updates: Env): string {
  const left = new Set(Object.keys(updates));
  const lines = text.replace(/\n+$/, "").split("\n").map((line) => {
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line.trim());
    if (!m || !left.has(m[1])) return line;
    left.delete(m[1]);
    return `${m[1]}=${updates[m[1]]}`;
  });
  for (const key of left) lines.push(`${key}=${updates[key]}`);
  return lines.filter((l, i) => l !== "" || i < lines.length - 1).join("\n") + "\n";
}

export function readEnvFile(path: string): Env {
  if (!existsSync(path)) throw new Error(`нет файла ${path}`);
  return parseEnv(readFileSync(path, "utf8"));
}

export function requireKeys(env: Env, keys: string[], file: string): void {
  const missing = keys.filter((k) => !env[k]);
  if (missing.length) throw new Error(`в ${file} не заданы: ${missing.join(", ")}`);
}

// temp file in the same directory + rename, so a crash never leaves half a file
export function writeEnvAtomic(path: string, text: string): void {
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, text, { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, path);
}

export interface S3Config {
  endpoint: string;
  bucket: string;
  publicBase: string;
  accessKey: string;
  secretKey: string;
}

export interface IgConfig {
  userId: string;
  token: string;
  api: string;
  tokenExpiresAt: string | null;
  file: string;
}

export function loadS3(env: NodeJS.ProcessEnv = process.env): S3Config {
  const file = join(configDir(env), "s3.env");
  const e = readEnvFile(file);
  requireKeys(e, ["S3_ENDPOINT", "S3_BUCKET", "S3_PUBLIC_BASE", "S3_ACCESS_KEY", "S3_SECRET_KEY"], file);
  return {
    endpoint: e.S3_ENDPOINT.replace(/\/+$/, ""),
    bucket: e.S3_BUCKET,
    publicBase: e.S3_PUBLIC_BASE.replace(/\/+$/, ""),
    accessKey: e.S3_ACCESS_KEY,
    secretKey: e.S3_SECRET_KEY,
  };
}

export function loadIg(env: NodeJS.ProcessEnv = process.env): IgConfig {
  const file = join(configDir(env), "ig.env");
  const e = readEnvFile(file);
  requireKeys(e, ["IG_USER_ID", "IG_TOKEN", "IG_API"], file);
  return {
    userId: e.IG_USER_ID,
    token: e.IG_TOKEN,
    api: e.IG_API.replace(/\/+$/, ""),
    tokenExpiresAt: e.IG_TOKEN_EXPIRES_AT || null,
    file,
  };
}
