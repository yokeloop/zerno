// The Instagram Graph API calls of a feed post: containers, their status,
// media_publish, the permalink, the publishing quota and the token refresh.
// The token goes as a query or form parameter and is cut out of every error;
// a URL with it is never printed. `Api` is injected so the tests never reach
// the network.

import type { IgConfig } from "./config.ts";
import { redact } from "./redact.ts";

export type Params = Record<string, string>;
export type Api = (method: "GET" | "POST", url: string, params: Params) => Promise<any>;

export const fetchApi: Api = async (method, url, params) => {
  const u = new URL(url);
  let body: string | undefined;
  const headers: Record<string, string> = { "User-Agent": "zerno", Accept: "application/json" };
  if (method === "GET") for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  else {
    headers["Content-Type"] = "application/x-www-form-urlencoded";
    body = new URLSearchParams(params).toString();
  }
  const res = await fetch(u, { method, headers, body });
  const text = await res.text();
  let parsed: any;
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = { raw: text.slice(0, 300) };
  }
  if (!res.ok || parsed?.error) {
    const err = parsed?.error;
    const detail = err ? `${err.message ?? ""} (type ${err.type ?? "?"}, code ${err.code ?? "?"}${err.error_subcode ? `/${err.error_subcode}` : ""})` : JSON.stringify(parsed);
    throw new Error(`${method} ${new URL(url).pathname}: HTTP ${res.status}: ${detail}`);
  }
  return parsed;
};

export type Sleep = (ms: number) => Promise<void>;
export const realSleep: Sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const POLL_MS = 10_000;
export const POLL_LIMIT_MS = 5 * 60_000;

export interface Ig {
  cfg: IgConfig;
  api: Api;
  sleep: Sleep;
  log: (msg: string) => void;
}

function call(ig: Ig, method: "GET" | "POST", path: string, params: Params = {}): Promise<any> {
  return ig.api(method, `${ig.cfg.api}/${path}`, { ...params, access_token: ig.cfg.token }).catch((e: Error) => {
    throw new Error(redact(e.message, [ig.cfg.token]));
  });
}

export interface Quota {
  usage: number;
  total: number | null;
}

export async function quota(ig: Ig): Promise<Quota> {
  const r = await call(ig, "GET", `${ig.cfg.userId}/content_publishing_limit`, { fields: "quota_usage,config" });
  const row = r?.data?.[0] ?? {};
  return { usage: Number(row.quota_usage ?? 0), total: row.config?.quota_total ?? null };
}

export async function containerStatus(ig: Ig, id: string): Promise<string> {
  const r = await call(ig, "GET", id, { fields: "status_code" });
  return String(r.status_code ?? "UNKNOWN");
}

export async function createImage(ig: Ig, imageUrl: string, opts: { carouselItem: boolean; caption?: string; altText?: string }): Promise<string> {
  const p: Params = { image_url: imageUrl };
  if (opts.carouselItem) p.is_carousel_item = "true";
  if (opts.caption !== undefined) p.caption = opts.caption;
  if (opts.altText) p.alt_text = opts.altText;
  const r = await call(ig, "POST", `${ig.cfg.userId}/media`, p);
  if (!r?.id) throw new Error("media: no id in the response");
  return String(r.id);
}

export async function createCarousel(ig: Ig, children: string[], caption: string): Promise<string> {
  const r = await call(ig, "POST", `${ig.cfg.userId}/media`, { media_type: "CAROUSEL", children: children.join(","), caption });
  if (!r?.id) throw new Error("media CAROUSEL: no id in the response");
  return String(r.id);
}

// one status round for all ids every POLL_MS, until every one is FINISHED
export async function waitFinished(ig: Ig, ids: string[]): Promise<void> {
  const deadline = Date.now() + POLL_LIMIT_MS;
  let pending = [...ids];
  for (let round = 0; ; round++) {
    const states = await Promise.all(pending.map((id) => containerStatus(ig, id)));
    const bad = pending.filter((_, i) => states[i] === "ERROR" || states[i] === "EXPIRED");
    if (bad.length) throw new Error(`containers ${bad.join(", ")}: ${bad.map((id) => states[pending.indexOf(id)]).join(", ")}`);
    pending = pending.filter((_, i) => states[i] !== "FINISHED");
    if (!pending.length) return;
    if (Date.now() + POLL_MS > deadline || round * POLL_MS >= POLL_LIMIT_MS)
      throw new Error(`containers not ready within 5 minutes: ${pending.join(", ")}`);
    ig.log(`waiting for ${pending.length} container(s): ${[...new Set(states)].join(", ")}`);
    await ig.sleep(POLL_MS);
  }
}

export async function publishContainer(ig: Ig, creationId: string): Promise<string> {
  const r = await call(ig, "POST", `${ig.cfg.userId}/media_publish`, { creation_id: creationId });
  if (!r?.id) throw new Error("media_publish: no id in the response");
  return String(r.id);
}

export async function mediaInfo(ig: Ig, mediaId: string): Promise<{ permalink: string | null; timestamp: string | null }> {
  const r = await call(ig, "GET", mediaId, { fields: "permalink,timestamp" });
  return { permalink: r.permalink ?? null, timestamp: r.timestamp ?? null };
}

export async function refreshToken(ig: Ig): Promise<{ token: string; expiresIn: number }> {
  const base = new URL(ig.cfg.api).origin;
  const r = await ig
    .api("GET", `${base}/refresh_access_token`, { grant_type: "ig_refresh_token", access_token: ig.cfg.token })
    .catch((e: Error) => {
      throw new Error(redact(e.message, [ig.cfg.token]));
    });
  if (!r?.access_token || !r?.expires_in) throw new Error("refresh_access_token: no access_token or expires_in in the response");
  return { token: String(r.access_token), expiresIn: Number(r.expires_in) };
}
