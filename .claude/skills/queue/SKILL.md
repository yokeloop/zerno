---
name: queue
description: Put kept posts into the Instagram publishing queue and read what is due — use when the photographer says «ставь в очередь», «запланируй», «опубликуй с такого-то числа», «что в очереди», «когда выйдет». Runs check, upload, approve and schedule per post after the photographer's word; the dotfiles timer on dirac publishes.
---

# The publishing queue

Every command runs from the root of the zerno repository. Writes to the bucket only after the photographer's word, and only for the posts that word names.

0. Posts approved on the review site: `pnpm zerno site series` shows them with their days, `pnpm zerno site queue` carries them all and reports. The approval there is the word; the steps below are for posts from `series keep`.
1. State: `pnpm zerno queue` (approved and queued posts, locally and in the bucket) and `pnpm zerno status`. When the local and the bucket column disagree, `pnpm zerno pull` brings the bucket's `post.json` back: the timer writes it after every publication.
2. Dates: the `publish_date` of each post in `series-<first>-<last>.json` that `series keep` wrote and the photographer saw, or the dates the photographer names. Never a date of your own. A day may hold several posts: the timer takes one queued post per run, the oldest due, so posts of the same time go out ten minutes apart.
3. Per post, in order, stopping at the first error:
   1. `pnpm zerno check <post>` — frames, caption and `post.json` against Instagram's limits;
   2. `pnpm zerno upload <post>`;
   3. `pnpm zerno approve <post>`;
   4. `pnpm zerno schedule <post> <YYYY-MM-DD> [HH:MM]` (Asia/Bangkok, 16:20 when left out).
   `zerno pull first` in an answer → `pnpm zerno pull`, then the same command again.
4. Check: `pnpm zerno queue` shows every named post `queued` in the bucket with its date and time in Asia/Bangkok; `pnpm zerno tick --dry-run` names the next post due and its checks.
5. Report: post → date, and the first one that goes out.

Taking a post off: `pnpm zerno unschedule <post>`, after the photographer's word. Publishing itself is the dotfiles timer `photo-post-tick.timer` on dirac, which looks every ten minutes and publishes one due post a run; `publish` and `tick` without `--dry-run` stay off here. After a publication the post's Instagram link is in the bucket's `post.json` (`pnpm zerno pull`, then `pnpm zerno status <post>`).
