// publish: every refusal first, then containers → FINISHED → media_publish →
// permalink. post.json is saved after each step that created something on
// Instagram, so a failure mid-way leaves the container ids in the history and
// a re-run can tell an already published container from a stale one.

import type { Ig } from "./instagram.ts";
import * as api from "./instagram.ts";
import { addEvent, now, type Post } from "./post.ts";
import { verifyUrls, type Storage } from "./storage.ts";

export interface PublishDeps {
  ig: Ig;
  storage: Storage;
  save: (post: Post) => Promise<void>;
  log: (msg: string) => void;
}

export interface Preflight {
  ok: boolean;
  problems: string[];
  quota: api.Quota | null;
}

export async function preflight(post: Post, checkErrors: string[], deps: PublishDeps, expected: Post["status"] = "approved"): Promise<Preflight> {
  const problems: string[] = [...checkErrors];
  if (post.instagram?.media_id) problems.push(`already published: media_id ${post.instagram.media_id}${post.instagram.permalink ? `, ${post.instagram.permalink}` : ""}`);
  if (post.status !== expected)
    problems.push(expected === "approved" ? `status ${post.status}, need approved (zerno approve after the engineer's word)` : `status ${post.status}, need ${expected}`);
  if (!post.urls || post.urls.length !== post.frames.length) problems.push("no urls, or their number differs from the number of frames: upload needed");
  else problems.push(...(await verifyUrls(deps.storage, post.urls)));
  if (post.instagram?.container_id) {
    const st = await api.containerStatus(deps.ig, post.instagram.container_id).catch((e: Error) => `unknown (${e.message})`);
    if (st === "PUBLISHED")
      problems.push(`container ${post.instagram.container_id} of the last attempt is already PUBLISHED: the post went out, media_id is not recorded — find it in Instagram and write it in by hand`);
    else deps.log(`container of the last attempt ${post.instagram.container_id}: ${st}, creating new ones`);
  }
  let q: api.Quota | null = null;
  try {
    q = await api.quota(deps.ig);
    if (q.total !== null && q.usage >= q.total) problems.push(`quota used up: ${q.usage}/${q.total} per 24 hours`);
  } catch (e) {
    problems.push(`quota: ${(e as Error).message}`);
  }
  return { ok: problems.length === 0, problems, quota: q };
}

export async function publish(post: Post, caption: string, deps: PublishDeps): Promise<void> {
  const { ig } = deps;
  const urls = post.urls as string[];
  const alt = (i: number) => post.alt_text?.[post.frames[i]];
  const block = (post.instagram ??= { media_id: null, permalink: null, container_id: null, children: [], published_at: null });
  const created: string[] = [];
  try {
    let creation: string;
    if (urls.length === 1) {
      creation = await api.createImage(ig, urls[0], { carouselItem: false, caption, altText: alt(0) });
      created.push(creation);
      deps.log(`container ${creation}`);
    } else {
      for (let i = 0; i < urls.length; i++) {
        created.push(await api.createImage(ig, urls[i], { carouselItem: true, altText: alt(i) }));
        deps.log(`frame ${i + 1}/${urls.length}: container ${created.at(-1)}`);
      }
      block.children = [...created];
      await api.waitFinished(ig, created);
      creation = await api.createCarousel(ig, created, caption);
      created.push(creation);
      deps.log(`carousel: container ${creation}`);
    }
    block.container_id = creation;
    addEvent(post, "containers_created", { container_id: creation, children: block.children });
    await deps.save(post);

    await api.waitFinished(ig, [creation]);
    addEvent(post, "publish_requested", { container_id: creation });
    await deps.save(post);
    const mediaId = await api.publishContainer(ig, creation);
    block.media_id = mediaId;
    post.status = "published";
    block.published_at = now();
    addEvent(post, "published", { media_id: mediaId });
    await deps.save(post);

    const info = await api.mediaInfo(ig, mediaId).catch((e: Error) => {
      deps.log(`permalink not received: ${e.message}`);
      return { permalink: null, timestamp: null };
    });
    block.permalink = info.permalink;
    if (info.timestamp) block.published_at = new Date(info.timestamp).toISOString().replace(/\.\d{3}Z$/, "Z");
    if (info.permalink) addEvent(post, "permalink", { permalink: info.permalink });
    await deps.save(post);
  } catch (e) {
    addEvent(post, "publish_failed", { error: (e as Error).message, containers: created });
    await deps.save(post).catch((se: Error) => deps.log(`post.json not saved: ${se.message}`));
    throw e;
  }
}
