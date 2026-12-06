// S3 GET/PUT/DELETE/LIST against Garage (S3-compatible) with AWS Signature Version 4, over
// node's crypto and fetch, path-style (<endpoint>/<bucket>/<key>), so the
// tool runs on a machine without `mc`. The keys never leave this module: they
// only feed the HMAC chain, and errors carry the S3 error code and the key.

import { createHash, createHmac } from "node:crypto";

export interface Credentials {
  accessKey: string;
  secretKey: string;
  region: string;
}

export interface SignInput {
  method: string;
  url: URL;
  headers: Record<string, string>;
  payloadHash: string;
  amzDate: string;
  service?: string;
}

export const EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

export function sha256Hex(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

function hmac(key: string | Buffer, data: string): Buffer {
  return createHmac("sha256", key).update(data, "utf8").digest();
}

// RFC 3986 unreserved characters stay, everything else is %XX (upper case)
export function uriEncode(s: string, keepSlash = false): string {
  let out = "";
  for (const ch of s) {
    if (/[A-Za-z0-9\-._~]/.test(ch) || (keepSlash && ch === "/")) out += ch;
    else for (const b of Buffer.from(ch, "utf8")) out += `%${b.toString(16).toUpperCase().padStart(2, "0")}`;
  }
  return out;
}

export function amzDate(at = new Date()): string {
  return at.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

export function signingKey(secret: string, date: string, region: string, service: string): Buffer {
  return hmac(hmac(hmac(hmac(`AWS4${secret}`, date), region), service), "aws4_request");
}

export function canonicalQuery(url: URL): string {
  const pairs = [...url.searchParams.entries()].map(([k, v]) => [uriEncode(k), uriEncode(v)]);
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  return pairs.map(([k, v]) => `${k}=${v}`).join("&");
}

// url.pathname is already percent-encoded by WHATWG URL; decode and re-encode
// with the S3 rules so `$`, `+`, spaces and Cyrillic come out the same way
export function canonicalPath(url: URL): string {
  return uriEncode(decodeURIComponent(url.pathname), true) || "/";
}

// Returns the Authorization header; `headers` must already hold every header
// to be signed (host, x-amz-date, x-amz-content-sha256, …), names in any case.
export function authorization(cred: Credentials, input: SignInput): string {
  const service = input.service ?? "s3";
  const date = input.amzDate.slice(0, 8);
  const lower = Object.entries(input.headers).map(([k, v]) => [k.toLowerCase(), v.trim().replace(/\s+/g, " ")] as const);
  lower.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const signed = lower.map(([k]) => k).join(";");
  const canonical = [
    input.method,
    canonicalPath(input.url),
    canonicalQuery(input.url),
    lower.map(([k, v]) => `${k}:${v}\n`).join(""),
    signed,
    input.payloadHash,
  ].join("\n");
  const scope = `${date}/${cred.region}/${service}/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", input.amzDate, scope, sha256Hex(canonical)].join("\n");
  const signature = createHmac("sha256", signingKey(cred.secretKey, date, cred.region, service)).update(toSign).digest("hex");
  return `AWS4-HMAC-SHA256 Credential=${cred.accessKey}/${scope},SignedHeaders=${signed},Signature=${signature}`;
}

export interface ListedObject {
  key: string;
  lastModified: string;
  size: number;
}

export interface S3Client {
  get(key: string): Promise<Buffer | null>;
  put(key: string, body: Uint8Array | string, type: string): Promise<void>;
  remove(key: string): Promise<void>;
  list(prefix: string): Promise<ListedObject[]>;
}

export type Fetch = (url: URL, init: { method: string; headers: Record<string, string>; body?: Uint8Array }) => Promise<Response>;

function xmlText(s: string): string {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}

export function parseList(xml: string): { objects: ListedObject[]; next: string | null } {
  const objects: ListedObject[] = [];
  for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
    const tag = (name: string) => new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(m[1]);
    const key = tag("Key");
    if (!key) continue;
    objects.push({
      key: xmlText(key[1]),
      lastModified: tag("LastModified")?.[1] ?? "",
      size: Number(tag("Size")?.[1] ?? 0),
    });
  }
  const truncated = /<IsTruncated>true<\/IsTruncated>/.test(xml);
  const next = /<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/.exec(xml);
  return { objects, next: truncated && next ? xmlText(next[1]) : null };
}

function s3Error(op: string, key: string, status: number, body: string): Error {
  const code = /<Code>([^<]*)<\/Code>/.exec(body)?.[1];
  return new Error(`S3 ${op} ${key}: HTTP ${status}${code ? ` ${code}` : ""}`);
}

export function s3Client(opts: { endpoint: string; bucket: string; accessKey: string; secretKey: string; region?: string; fetch?: Fetch; now?: () => Date }): S3Client {
  const cred: Credentials = { accessKey: opts.accessKey, secretKey: opts.secretKey, region: opts.region ?? "us-east-1" };
  const doFetch: Fetch = opts.fetch ?? ((url, init) => fetch(url, { ...init, body: init.body as BodyInit | undefined }));
  const base = opts.endpoint.replace(/\/+$/, "");
  const objectUrl = (key: string) => new URL(`${base}/${uriEncode(opts.bucket)}/${key.split("/").map((p) => uriEncode(p)).join("/")}`);

  async function send(method: string, url: URL, body?: Uint8Array, extra: Record<string, string> = {}): Promise<Response> {
    const payloadHash = body ? sha256Hex(body) : EMPTY_SHA256;
    const date = amzDate(opts.now?.() ?? new Date());
    const headers: Record<string, string> = { host: url.host, "x-amz-content-sha256": payloadHash, "x-amz-date": date, ...extra };
    headers.Authorization = authorization(cred, { method, url, headers: { ...headers }, payloadHash, amzDate: date });
    const { host: _host, ...sent } = headers;
    return doFetch(url, { method, headers: sent, body });
  }

  return {
    async get(key) {
      const res = await send("GET", objectUrl(key));
      if (res.status === 404) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      if (!res.ok) throw s3Error("GET", key, res.status, buf.toString("utf8"));
      return buf;
    },
    async put(key, body, type) {
      const bytes = typeof body === "string" ? Buffer.from(body, "utf8") : body;
      const res = await send("PUT", objectUrl(key), bytes, { "content-type": type });
      if (!res.ok) throw s3Error("PUT", key, res.status, await res.text());
    },
    async remove(key) {
      const res = await send("DELETE", objectUrl(key));
      if (!res.ok && res.status !== 404) throw s3Error("DELETE", key, res.status, await res.text());
    },
    async list(prefix) {
      const out: ListedObject[] = [];
      let token: string | null = null;
      do {
        const url = new URL(`${base}/${uriEncode(opts.bucket)}`);
        url.searchParams.set("list-type", "2");
        url.searchParams.set("prefix", prefix);
        if (token) url.searchParams.set("continuation-token", token);
        const res = await send("GET", url);
        const text = await res.text();
        if (!res.ok) throw s3Error("LIST", prefix, res.status, text);
        const page = parseList(text);
        out.push(...page.objects);
        token = page.next;
      } while (token);
      return out;
    },
  };
}
