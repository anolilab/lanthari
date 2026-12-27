import { defineConfig } from "@visulima/vis/config";

// Task definitions live in project.json (the engine) and apps/service/project.json (the service). The package.json scripts stay plain
// commands, so a vis target never calls itself.
export default defineConfig({
    // Runs from the pre-commit hook on the staged files only. Files under apps/service are in .prettierignore, so Prettier skips them.
    staged: {
        "*.{ts,tsx,js,mjs,cjs,json,md,yml,yaml,css}": "prettier --write --ignore-unknown",
    },

    // The 33 existing findings (test fixtures, password inputs, locale strings) are triaged in the baseline; a new finding fails the scan.
    // The baseline file is left out of the scan: it quotes every triaged match, so a staged copy would report them all as new.
    secrets: { baseline: ".secrets-baseline.json", walk: { excludePatterns: [".secrets-baseline.json"] } },
});
