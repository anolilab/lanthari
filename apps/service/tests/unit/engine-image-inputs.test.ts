import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

// `lunora deploy` builds `Dockerfile.engine` and pushes the image; Cloudflare compares it by digest, and a new digest moves the container application to a new
// version, which cuts off a check that is running. These tests keep the two things that make the digest depend on the engine's inputs and on nothing else, and
// that can be checked without Docker. That two builds give one image is shown by building twice with Docker (`docker build -f Dockerfile.engine .`, image ids compared), not by a test.
const source = (path: string): string => readFileSync(new URL(`../../../../${path}`, import.meta.url), "utf8");

const lines = (text: string): string[] =>
    text
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== "" && !line.startsWith("#"));

/** The Dockerfile's instructions, a `\` continuation joined to its line. */
const instructions = (): string[] => lines(source("Dockerfile.engine").replaceAll(/\\\n/g, " "));

// The repository's own files the image is made from. Anything else in the repository (`apps/`, `.github/`, a generated tree, a state folder) must not reach
// the builder: a change there would otherwise change a layer, and with it the digest.
const ALLOWED = ["package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "src"];

describe("the engine image's build context", () => {
    const ignore = lines(source(".dockerignore"));

    it("leaves everything out first and lets back in only the engine's inputs", () => {
        expect(ignore[0]).toBe("*");
        expect(ignore.filter((line) => line.startsWith("!"))).toStrictEqual(ALLOWED.map((path) => `!${path}`));
    });

    it("keeps the files a machine leaves in a folder out of the image", () => {
        expect(ignore).toContain("**/.DS_Store");
    });

    it("keeps the tests and fixtures of the engine's own tree out of the image", () => {
        expect(ignore).toContain("**/*.test.ts");
        expect(ignore).toContain("**/__reports__");
        expect(ignore).toContain("src/lib/site-check/reference");
    });

    it("copies only those inputs from the build context", () => {
        const copied = instructions()
            .filter((line) => line.startsWith("COPY ") && !line.includes("--from="))
            .flatMap((line) => line.split(/\s+/).slice(1).filter((word) => !word.startsWith("--")).slice(0, -1));

        expect(copied.length).toBeGreaterThan(0);

        for (const path of copied) {
            expect(ALLOWED, `COPY ${path}`).toContain(path);
        }
    });
});

describe("the engine image's reproducibility", () => {
    const all = instructions();

    it("names its base image once, by digest", () => {
        const args = all.filter((line) => line.startsWith("ARG NODE_IMAGE="));

        expect(args).toHaveLength(1);
        expect(args[0]).toMatch(/^ARG NODE_IMAGE=node:[\w.-]+@sha256:[\da-f]{64}$/);

        const bases = all.filter((line) => line.startsWith("FROM ")).map((line) => line.split(/\s+/)[1]);

        for (const base of bases) {
            expect(["${NODE_IMAGE}", "scratch"], `FROM ${base}`).toContain(base);
        }
    });

    it("stamps the image and its files with a constant time, not the time of the build", () => {
        expect(all.some((line) => /^ARG SOURCE_DATE_EPOCH=\d+$/.test(line))).toBe(true);
        expect(all.some((line) => line.startsWith("RUN ") && line.includes('touch -h -d "@${SOURCE_DATE_EPOCH}"'))).toBe(true);
        expect(all.filter((line) => line.startsWith("RUN ")).some((line) => /\bdate\b|\bgit\b/.test(line))).toBe(false);
    });

    it("ends in an empty image that holds the one flattened file system", () => {
        const froms = all.filter((line) => line.startsWith("FROM "));

        expect(froms.at(-1)).toBe("FROM scratch");
        expect(all).toContain("COPY --from=rootfs / /");
    });

    it("fills no cache at build time (a V8 code cache differs from one build to the next)", () => {
        expect(all.some((line) => line.includes("NODE_COMPILE_CACHE") || line.includes("compile-cache"))).toBe(false);
    });
});
