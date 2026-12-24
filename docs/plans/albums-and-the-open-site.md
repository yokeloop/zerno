# Albums and the photographer's own page

Idea of the photographer, 2026-12-24. OPEN since 2026-12-25 with all 18 series that have posts (steps 1 and a part of 2 below; closing a selection, the button in grain, the wide frames in posts and the bot are still to come). The pages stand in `moments/open.html` and `moments/src/open/` (home, a series, the viewer without downloads), drawn from the real series, and on the canvas https://claude.ai/artifact/JgYgsStF2PiCdBp9Nxaz7F. The address: `helios-m42.x9b.dev` (photographer: a subdomain named as the Instagram account; a host name takes no underscore).

## What it is for (photographer, 2026-12-25)

To be seen: the photos are taken, worked on, collected and planned here, go to Instagram in pieces and stand on the page whole. The page is about Ivan Hilkov, a developer with this hobby, a photo blog; not about the lens. The authorship is plain: Instagram, Telegram, GitHub. Fujifilm is only the latest camera.

- **From a post to its place.** A link in a caption cannot be pressed, so the profile links the home page: «Latest on Instagram» shows the covers of the posts, the newest first, and each leads to its chapter, `/<series>#<post>`. A series of several posts is read post by post, in the photographer's order, with the caption and the way back to the post; what never went to Instagram follows.
- **The story in the text** comes from the photographer's own 643 posts (4 Dec 2023 – Dec 2026): day 1 with a Sony NEX-7 and a Helios-44; 313 numbered days up to 29 Oct 2024; Sony A6300, A7C, A7S, Fujifilm X-E1, X100, X-T2, a Nikon FG-20 with film, now the X100VI.
- **Private shoots**: an album of its own behind a password, with the archive to download, as the family one; never on the home page.
- **Later**: Threads, stickers.
- **Others' sites** (read 2026-12-25: Paul Stamatiou, Craig Mod, Om Malik, Manuel Moreale and others): one line on who it is at the top; photos apart from the writing; none of those read links a series to the next one or a post of a social network to its page. To avoid: a pop-up asking to subscribe, a feed without series, many calls at once.
- Spectrum (16 posts, 160 frames, made before the review site) is a series here too; its frames come from the post folders.

## The way of a photo

1. **Selection** (Library): sorted, edited, rejected. A workbench.
2. **Album** (Albums): the photographer closes the selection. Its picks become the album, whole; the rejected ones stay out of it. From then on the photos are only looked at: no flags, stars, crops or edits. The RAF stay where they are, nothing is deleted.
3. **Posts**: a part of the album goes to Instagram; captions, days and Approve go on working as now.
4. **The open site**: every photo of the album at once, not waiting for the queue. A home page says who the photographer is, links to Instagram and shows the open albums, the series linked to one another.
5. **The bot**: the photographer gets grain, anybody else the open site, only to look.

## What closing means

- Before closing: no unmarked frames, no edits waiting for `site apply`.
- Edits belong to the frame, not to the selection: a closed frame is closed in every selection it stands in.
- A closed selection can be opened again on purpose, by the photographer only.
- The agent does not offer frames of a closed selection again when it looks through the catalog for a new theme. Rejected frames are struck off: not in the album, never offered again (photographer: «они не подошли и мы их просто вычеркиваем»). The wide ones are the exception, see below.

## Publishing

- One press per album, by the photographer; the agent never opens an album itself. It can be updated and taken off.
- The family album stays behind its password and is not shown on the home page.
- The open server has no access to the review site. It gets the renders of 1600 px that are there already; no downloads in open albums.
- An album holds the picks of its selection and the frames of its posts taken from elsewhere (On the Wire has two of Daylight).
- Everything on the open site is in English (photographer, 2026-12-24: «всё должно быть на английском»): the words about the photographer, titles, captions, dates and the names of places too, which are Russian keywords in the catalog. An album takes the English title of its series (Silent Voice of Asia, not «Язык города»). A link in an Instagram caption cannot be pressed: the address stands in the profile.

## Wide frames

The photographer likes to crop some frames wide, as in the cinema, and rejected them only to keep them out of Instagram. Three slides of 4:5 side by side are 12:5 = 2.4 : 1, the very format of those crops (1155 is 2.42, 1160 2.51, 1157 2.73, 1170 3.04: four slides, 3.2 : 1). So:

- «Wide 12:5» and «16:5» among the ratios of the crop, with the lines of the cuts, so no figure is cut in two.
- A wide frame stands in the album whole, over the full width of the page.
- In a post it takes 3 or 4 of the 10 slides, one after another: a swipe goes along one photo. Rendered from the RAF, a slide keeps its full 1080 px (the frame is over 7000 px wide).
- `POST_FRAMES` counts slides, not frames, then; the preview and the publisher get the slides.
- The first to try: Fire on the Sand 1155, 1157, 1160, 1170; also 3047 (On the Wire) and 417 (One Window). A trial from the ready renders: `~/.cache/zerno/wide/trial.png` on einstein.

## The RAF of what is struck off

An edit never changes the RAF: it is a few lines in the catalog, and its steps, versions and start are kept already. Going back to the default look and repeating the edit later is possible now, and it frees no space.

## Order

1. The home page and one album for a trial, Fire on the Sand, on the canvas first.
2. Closing and the button in grain; then the albums one by one, as the photographer closes them.
3. The bot for others.
