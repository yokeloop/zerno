// The review site's page: Svelte 5 built by Vite into site/dist, which the node
// server of src/site/server.ts serves. `pnpm site:dev` proxies /api and /img to
// the live site on fermi so the page can be tried against real selections.
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "vite";

const live = process.env.ZERNO_SITE_URL ?? "https://photo.x9b.dev";

// the list of the films is asked for by its content: a page and a service worker that kept an
// older list would show no new film and draw its presets without it (2026-12-22)
const index = join(import.meta.dirname, "public/looks/index.json");
const LOOKS = existsSync(index) ? createHash("sha256").update(readFileSync(index)).digest("hex").slice(0, 10) : "none";

export default defineConfig({
  root: import.meta.dirname,
  plugins: [svelte()],
  define: { __LOOKS__: JSON.stringify(LOOKS) },
  build: { outDir: "dist", emptyOutDir: true, target: "es2022" },
  server: { proxy: { "/api": { target: live, changeOrigin: true }, "/img": { target: live, changeOrigin: true } } },
});
