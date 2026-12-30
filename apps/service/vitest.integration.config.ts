import { defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        fileParallelism: false,
        hookTimeout: 180_000,
        include: ["tests/integration/**/*.test.ts"],
        testTimeout: 60_000,
    },
});
