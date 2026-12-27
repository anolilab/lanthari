import { defineConfig } from "vite";

// The Studio is a static page: `src/main.ts` mounts it, `src/worker.ts` serves it behind Cloudflare Access.
export default defineConfig({ build: { outDir: "dist", emptyOutDir: true } });
