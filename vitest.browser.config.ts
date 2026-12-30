import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

// The browser suites outside the reference sites: local loopback fixtures in a real Chrome, no public site. The reference
// suite, rebinding and the pinning proxy keep their own workflow (`reference-sites.yml`), so this config leaves them out.
export default defineConfig({
    resolve: {
        alias: { "@": fileURLToPath(new URL("src", import.meta.url)) },
    },
    test: {
        environment: "node",
        exclude: [
            "**/node_modules/**",
            "src/lib/site-check/reference/**",
            "src/lib/site-check/capture/rebinding.browser.test.ts",
            "src/lib/site-check/capture/pinned-proxy.browser.test.ts",
        ],
        fileParallelism: false,
        include: ["src/**/*.browser.test.ts"],
    },
});
