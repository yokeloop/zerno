---
name: journal
description: Record the result of a photo session in docs/journal.md, commit the working tree and push — use when the photographer writes "journal", "/journal", «журнал», «зафиксируй», «запиши результат», «залогируй сессию». Writes what was done with the frames, the catalog, the posts and the code, the photographer's decisions and the next step, then commits and pushes to main.
---

# Journal → commit → push

One pass, no confirmation prompts: invoking this skill is the word to commit and push.

Most of the photo work leaves no trace in git: the OmaRAW catalog, the RAW folders, the post folders and the bucket live outside the repository. The journal entry is their only record, and the next session reads it first. Write it so that a session which has `CLAUDE.md` and nothing else can carry on.

## 1. Survey

```sh
date -u '+%Y-%m-%d %H:%M UTC'; git status --porcelain; git log --oneline -5; git log --oneline @{u}..HEAD
```

Then the state the entry quotes, read-only:

```sh
pnpm zerno queue
sqlite3 -readonly "file:$HOME/.local/share/omaraw/catalog.db?immutable=1" "select count(*), sum(rating>0), sum(flag=1), sum(flag=-1) from assets where variant=0"
```

Nothing changed, nothing unpushed and nothing decided in the session — say so and write nothing.

## 2. Commit the code

Commit every modified and untracked file except the journal, in atomic commits: one logical change each, `type(scope): sentence` in English (`feat`, `fix`, `refactor`, `docs`, `chore`), the docs that explain a change in the same commit as the change. Run `pnpm test` before a commit that touches `src/` or `test/`; a failing test is fixed or reported, never committed silently. Stage by name, never `git add -A`. Never commit a secret (`*.env`, keys, tokens) or a photo (RAF, JPEG, previews): photos live outside the repository. No commit trailer of any kind.

## 3. Write the entry

`docs/journal.md` is newest first: today's `## YYYY-MM-DD` (UTC) right under the title, and inside it the newest `### HH:MM UTC — <title>` first. Create the file with the title `# zerno journal` when it does not exist. Times come from `date -u`, never invented.

```markdown
### 14:05 UTC — <short lowercase title that says what happened>

**What done:** what changed and why, 1–5 sentences.
**Frames:** the card or the days imported (`~/Pictures/RAW/<day>`, how many), the places set, the candidates proposed, the picks the photographer made, edits written into the catalog (frame ids or ranges, which values).
**Posts:** folders kept (`NNN-<slug>`), queued with their dates, published with their links.
**Code:** `path/one`, `path/two` — or none.
**Photographer's decisions:** what the photographer chose or ruled, quoted in their language when the wording matters.
**Next:** the first step of the next session, startable without a question; what waits on the photographer.
**Commit:** `<sha>`, `<sha>` — or `self`.
```

`What done`, `Next` and `Commit` are always there; the other fields when they apply. Use these too when they fit: `**Gotcha worth keeping:**` (a trap that will bite again — also add it to `docs/pipeline.md`), `**Wrong turn:**` (a path tried and dropped), `**Still open:**`.

A rule the photographer gave in the session goes into `CLAUDE.md` or the skill it concerns, not only into the journal — commit it in step 2.

The entry is in English; the photographer's quotes stay in their language. Never a secret, a token or a key in it.

## 4. Commit the journal and push

```sh
git add docs/journal.md && git commit -m "docs(journal): log <topic>"
git push
```

The journal commit is the last one. Rejected as non-fast-forward: `git pull --rebase`, then push again; never force-push.

## 5. Report

In the photographer's language, short: the entry's title, the commits with their subjects, what was pushed, and the `Next` line.

## At the start of the next session

Read the top entry of `docs/journal.md` before proposing anything: its `Next` line is where the work continues.
