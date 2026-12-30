import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

// The engine and its tests need a plain Node environment and the `@/` alias; the service under apps/service has its own config.
export default defineConfig({
    resolve: {
        alias: { "@": fileURLToPath(new URL("src", import.meta.url)) },
    },
    test: {
        environment: "node",
        include: ["src/**/*.test.ts"],
    },
});
