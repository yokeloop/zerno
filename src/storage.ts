// The public Garage bucket: writes and bucket reads go through the SigV4
// client in s3.ts against S3_ENDPOINT, public reads are plain HEADs of the
// public base (what Instagram sees).

import { readFileSync } from "node:fs";
import type { S3Config } from "./config.ts";
import { s3Client, type S3Client } from "./s3.ts";

export function contentType(name: string): string {
  if (/\.jpe?g$/i.test(name)) return "image/jpeg";
  if (/\.txt$/i.test(name)) return "text/plain; charset=utf-8";
  if (/\.json$/i.test(name)) return "application/json";
  throw new Error(`${name}: неизвестный тип файла`);
}

export function objectKey(prefix: string, dir: string, file: string): string {
  return [prefix, dir, file].filter(Boolean).join("/");
}

export function publicUrl(s3: S3Config, key: string): string {
  return `${s3.publicBase}/${key.split("/").map(encodeURIComponent).join("/")}`;
}

export interface Head {
  status: number;
  type: string | null;
  length: number | null;
}

export interface Storage {
  put(localPath: string, key: string, type: string): Promise<void>;
  remove(key: string): Promise<void>;
  head(url: string): Promise<Head>;
}

export function bucketClient(s3: S3Config): S3Client {
  return s3Client({ endpoint: s3.endpoint, bucket: s3.bucket, accessKey: s3.accessKey, secretKey: s3.secretKey });
}

export function s3Storage(s3: S3Config, client: S3Client = bucketClient(s3)): Storage {
  return {
    put: (localPath, key, type) => client.put(key, readFileSync(localPath), type),
    remove: (key) => client.remove(key),
    head: fetchHead,
  };
}

export async function fetchHead(url: string): Promise<Head> {
  const res = await fetch(url, { method: "HEAD", headers: { "User-Agent": "photo-post", "Cache-Control": "no-cache" } });
  const len = res.headers.get("content-length");
  return { status: res.status, type: res.headers.get("content-type"), length: len === null ? null : Number(len) };
}

// every frame URL must answer 200 with image/jpeg, or Instagram will refuse it
export async function verifyUrls(storage: Storage, urls: string[]): Promise<string[]> {
  const problems: string[] = [];
  const heads = await Promise.all(urls.map((u) => storage.head(u).catch((e: Error) => ({ status: 0, type: e.message, length: null }))));
  heads.forEach((h, i) => {
    if (h.status !== 200 || !h.type?.startsWith("image/jpeg")) problems.push(`${urls[i]}: HTTP ${h.status}, ${h.type ?? "без Content-Type"}`);
  });
  return problems;
}
