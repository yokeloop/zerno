// The review site's page: Svelte 5 built by Vite into site/dist, which the node
// server of src/site/server.ts serves. `pnpm site:dev` proxies /api and /img to
// the live site on fermi so the page can be tried against real selections.
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";

const live = process.env.ZERNO_SITE_URL ?? "https://photo.x9b.dev";

export default defineConfig({
  root: import.meta.dirname,
  plugins: [svelte()],
  build: { outDir: "dist", emptyOutDir: true, target: "es2022" },
  server: { proxy: { "/api": { target: live, changeOrigin: true }, "/img": { target: live, changeOrigin: true } } },
});
