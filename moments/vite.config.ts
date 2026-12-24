// The pages of moments.x9b.dev: Svelte 5 built by Vite into moments/dist, which the server
// of src/moments/server.ts serves under /-/. `pnpm moments:build`; the design:
// https://claude.ai/artifact/REw6v8WmyDdt79Hv4hvrF9
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { join } from "node:path";
import { defineConfig } from "vite";

const page = (f: string) => join(import.meta.dirname, f);

export default defineConfig({
  root: import.meta.dirname,
  base: "/-/",
  plugins: [svelte()],
  // nothing inline: the server's content security policy takes only files of its own
  build: { outDir: "dist", emptyOutDir: true, target: "es2022", assetsInlineLimit: 0, modulePreload: { polyfill: false }, rollupOptions: { input: { album: page("album.html"), login: page("login.html"), home: page("home.html"), open: page("open.html") } } },
});
