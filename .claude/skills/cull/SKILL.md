---
name: cull
description: Sort the photo archive — use when the photographer asks to go through old or new frames, «разбери фото», «отбери кадры», «что из этого стоит», «предложи кандидатов». Looks at frames nobody rated, day by day and place by place, and proposes candidates on preview sheets; the photographer sets the picks in OmaRAW.
---

# Proposing candidates from the archive

The agent proposes; the photographer picks. OmaRAW refuses `setFlag`, `setRating` and `setLabel` from the command line, and the rules forbid them anyway. Nothing in the catalog changes in this skill.

1. What is there to sort, read-only:
   ```sh
   db="file:$HOME/.local/share/omaraw/catalog.db?immutable=1"
   sqlite3 -readonly "$db" "select substr(captured_at,1,10) d, count(*), sum(rating>0), sum(flag=1), sum(flag=-1) from assets where variant=0 group by d order by d"
   ```
   Frames with `rating = 0 and flag = 0` are not looked at yet; `flag = -1` are rejected and stay out. Agree with the photographer on the scope first — a trip, a month, a place — and name its size. Do not start on thousands of frames at once.
2. Take one place at a time (place keywords, see skill `import`): a set never mixes countries. Frames without a place keyword: group them by day folder and ask the photographer where it was before proposing.
3. Previews without developing: the embedded camera JPEG of each RAF.
   ```sh
   out=$(mktemp -d)/cull; mkdir -p "$out"
   exiftool -b -PreviewImage -w "$out/%f.jpg" ~/Pictures/RAW/<YYYY-MM-DD>/
   montage -label '%t' "$out"/*.jpg -auto-orient -resize 480x480 -tile 6x6 -geometry +6+6 -title '<day> <place>' "$out/sheet-%02d.jpg"
   ```
   Sheets of at most 36 frames, with the file name under each frame. Keep previews in a temporary folder, never next to the RAF. Edited frames (`edit_rev > 0`) look different from the camera JPEG: export those through `omaraw export` when it matters.
4. Open every sheet with the Read tool and judge by art only: light, form, moment, and how frames work in a row. Faces, plates, brands and signs are never a reason against. Among near-duplicates keep the strongest and leave the others out; leave out a published, queued or already selected frame and its neighbours of the same scene too (compare with a sheet of the published frames in `~/Pictures/export/instagram`). A crooked horizon is not a reason against: it is fixed in the edit.
5. Report per place: the candidate file names (and catalog ids), one line each on why, the near-duplicate groups with the one you would keep, and how many frames you passed over. Offer a possible series when a theme shows (a colour, a light, a place, a time of day) — the size of a post is 10 frames.
6. The photographer sets the flags in OmaRAW. Then `pnpm zerno series` (skill `series`) makes the posts from the picks.
