// The photographer's applied edits as calibration cases for site/calib.html: for every frame
// whose edit OmaRAW has rendered, its base copy and the render go to site/public/calib and the
// edit with the frame's start to site/public/calib/jobs.json. Then, under `pnpm site:dev`:
//   await calib.edits()                         mean error of the preview over all of them
//   await calib.fitEdits({ exposure: [0.8, 0.9, 1.1] })   search the model's constants
//   node --experimental-strip-types site/scripts/calib-edits.ts
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cacheDir, siteConfig } from "../../src/site/client.ts";

const cfg = siteConfig();
const get = async (path: string) => {
  const r = await fetch(`${cfg.url}${path}`, { headers: { authorization: `Bearer ${cfg.token}` } });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
};
const out = join(dirname(fileURLToPath(import.meta.url)), "../public/calib");
mkdirSync(out, { recursive: true });
const start = new Map<number, unknown>();
for (const s of await get("/api/selections")) for (const f of (await get(`/api/selections/${s.slug}`)).frames) if (f.start) start.set(f.id, f.start);
const jobs = [];
for (const e of await get("/api/agent/edits?state=applied")) {
  const base = join(cacheDir(), `${e.id}-m.jpg`), render = join(cacheDir(), `${e.id}-r.jpg`);
  // edits of the first site (turn, crop, exposure, contrast, saturation only) predate the model
  if (!("temp" in e.edit)) continue;
  if (!start.has(e.id) || !existsSync(base) || !existsSync(render)) continue;
  copyFileSync(base, join(out, `${e.id}-base.jpg`));
  copyFileSync(render, join(out, `${e.id}-omaraw.jpg`));
  jobs.push({ id: e.id, start: start.get(e.id), edit: e.edit });
}
writeFileSync(join(out, "jobs.json"), JSON.stringify(jobs));
console.log(`${jobs.length} edits with OmaRAW's render in ${out}`);
