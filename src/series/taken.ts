// The dates that already have a post: queued posts in the local folders and in
// the bucket, and the dates of earlier series manifests. Reads only.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { hasPost, listPostDirs, readPost, type Post } from "../post.ts";
import { formatLocal } from "../schedule.ts";

const MANIFEST_RE = /^series-\d{3}-\d{3}\.json$/;

export async function takenDates(root: string, bucketPosts: () => Promise<{ post: Post }[]>): Promise<string[]> {
  const out: string[] = [];
  const add = (post: Post) => {
    if (post.status === "queued" && post.publish_at) out.push(formatLocal(post.publish_at).slice(0, 10));
  };
  for (const d of listPostDirs(root)) {
    const dir = join(root, d);
    if (!hasPost(dir)) continue;
    try {
      add(readPost(dir));
    } catch {
      continue;
    }
  }
  for (const e of await bucketPosts()) add(e.post);
  if (existsSync(root))
    for (const name of readdirSync(root).filter((n) => MANIFEST_RE.test(n))) {
      const m = JSON.parse(readFileSync(join(root, name), "utf8"));
      for (const p of Array.isArray(m?.posts) ? m.posts : []) if (typeof p?.publish_date === "string") out.push(p.publish_date);
    }
  return out;
}
