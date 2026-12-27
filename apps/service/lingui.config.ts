import { defineConfig } from "@lingui/cli";

// German is the source language: a message's id is its German text, and the English catalog carries the translations.
export default defineConfig({
    catalogs: [
        {
            include: ["src"],
            path: "<rootDir>/src/locales/{locale}/messages",
        },
    ],
    locales: ["de", "en"],
    sourceLocale: "de",
});
