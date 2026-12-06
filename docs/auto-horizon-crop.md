# An automatic horizon and crop: what was tried and what would come next

Nothing of this note is built. Today the agent decides the horizon and the crop of every
frame by eye, between `zerno series prepare` and `zerno series build`, and writes them into
`decisions.json` (`.claude/skills/series/SKILL.md`).

Sources: the photographer's work journal, entries of 2026-11-25 and 2026-12-02. The
research page on Derive (`wq6cxhvp`) was not read: this session had no access to Derive.
Its conclusions are taken from the journal's summary of it.

## What was tried on the series «Spectrum»

106 of the 311 frames of «Spectrum» were levelled by the `ashift` module, `cropmode` 2 and
`rotation` (a positive angle turns the picture counter-clockwise). The Hough and OpenCV line
detectors gave unreliable angles, so the angles came from the agent looking at strips of
rotated copies of each frame. OmaRAW's own auto level, `engine.correctGeometry`, answers
`ok` in a headless run and changes nothing. The crops were drawn to 4:5 with
`engine.setCrop`.

## The method the research names

- Horizon: GeoCalib as the first pass, with its `roll_uncertainty`; a frame passes only when a
  mirrored copy and a copy turned by a known angle give the same answer. A vision model looks
  only at the frames that stay uncertain.
- Crop: GAIC scores crop candidates of a fixed ratio that the tool cuts itself; a model never
  draws a free crop. A candidate that cuts a face or a figure is vetoed, and a margin rule must
  hold before any tightening. The published numbers show a vision model picks well and draws
  badly, and that no crop beats most models.

## How it would prove itself

Its angle and its crop are compared with the values the agent wrote into `decisions.json` of
the kept runs (`<post root>/_series/<run>/decisions.json`, next to `run.json` in the state
`kept`). It is taken only when it agrees with the agent on most frames and names the frames
where it does not.

## Where it would join

As the author of `rotation` and `crop` in `decisions.json`, written before the agent looks
at the previews; the agent then checks its values instead of choosing them. `zerno series
build` stays as it is.
