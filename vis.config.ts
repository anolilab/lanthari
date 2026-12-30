import { defineConfig } from "@visulima/vis/config";

// Task definitions live in project.json (the engine) and apps/service/project.json (the service). The package.json scripts stay plain
// commands, so a vis target never calls itself.
export default defineConfig({
    // Every push to `main` opens or updates one release pull request from the conventional commits; merging it tags `v<version>` and makes
    // the GitHub release (`.github/workflows/release.yml`), and the tag deploys (`deploy.yml`). Nothing goes to npm.
    release: {
        // `vis release` calls itself unstable and asks for this.
        acknowledgeUnstable: true,
        // Before 1.0 a breaking change raises the minor version.
        bumpMinorPreMajor: true,
        channels: { main: { mode: "version-pr", tag: "latest" } },
        // Lanthari ships as one thing, so one package carries the version of everything that is deployed.
        defaultManaged: false,
        packages: {
            service: {
                // The engine (`src`) goes out in the service's container, the Studio with the same tag. See `scripts/vis-release-paths.mjs`.
                additionalPaths: ["src/**", "apps/studio/**", "Dockerfile.engine", "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml"],
                managed: true,
            },
        },
        privatePackages: { tag: true, version: true },
        releaseTagPattern: "v{version}",
        versionPr: {
            // The "CLA" check asks every pull request for this sentence.
            preamble: "By submitting this pull request, I confirm that I have read and agree to the Contributor License Agreement in CONTRIBUTOR_AGREEMENT.md.",
            // The title becomes the squash commit, and the "Semantic Pull Request" check refuses the default one.
            title: "chore(release): version packages",
        },
    },

    // Runs from the pre-commit hook on the staged files only. Files under apps/service are in .prettierignore, so Prettier skips them.
    staged: {
        "*.{ts,tsx,js,mjs,cjs,json,md,yml,yaml,css}": "prettier --write --ignore-unknown",
    },

    // The 33 existing findings (test fixtures, password inputs, locale strings) are triaged in the baseline; a new finding fails the scan.
    // The baseline file is left out of the scan: it quotes every triaged match, so a staged copy would report them all as new.
    secrets: { baseline: ".secrets-baseline.json", walk: { excludePatterns: [".secrets-baseline.json"] } },
});
