import { fileURLToPath } from "node:url";

import { lingui } from "@lingui/vite-plugin";
import babel from "@rolldown/plugin-babel";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
    // The Lingui macro, so a component test can render a component that uses `<Trans>` and `msg`. Not the React Compiler: nothing here needs it.
    plugins: [lingui(), react(), babel({ plugins: ["@lingui/babel-plugin-lingui-macro"] })],
    resolve: {
        alias: [
            { find: "#lunora/_generated/internal.js", replacement: fileURLToPath(new URL("tests/support/internal-shim.ts", import.meta.url)) },
            // The engine's source, for the tests that compare a page's facts with its rule registries (`tests/unit/topic-rules.test.ts`).
            { find: /^@\/(.*)$/, replacement: `${fileURLToPath(new URL("../../src", import.meta.url))}/$1` },
            { find: /^~\/(.*)$/, replacement: `${fileURLToPath(new URL("src", import.meta.url))}/$1` },
        ],
    },
    test: {
        include: ["tests/unit/**/*.test.ts", "tests/unit/**/*.test.tsx"],
    },
});
