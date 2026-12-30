import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * `docs/deploy-env.md` is kept by hand. This test compares its names with what the code reads: every name read from the environment (or declared in
 * `wrangler.jsonc`) has a row or a bullet there, and every row is read by the code or listed in READ_ELSEWHERE. The engine's own reads are
 * under the repository root's `src`, so they are scanned too.
 */
const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
const SOURCES = ["../../lunora", "../../src", "../../scripts", "../../../../src/server", "../../../../src/lib", "../../wrangler.jsonc", "../../alchemy.run.ts", "../../vite.config.ts"];
/** Flags of the runtime and the bundler, not configuration of a deployment. */
const NOT_CONFIGURATION = new Set(["DEV", "LOCALAPPDATA", "NODE_ENV", "PROD", "SSR"]);
/** Names that stay in the table although no source of this repository reads them with a pattern below: an installed `@lunora/*` package reads them, or the code holds the name in a constant. */
const READ_ELSEWHERE = new Set(["DATA_ENCRYPTION_KEY", "DATA_ENCRYPTION_KEY_PREVIOUS", "LUNORA_MAIL_CAPTURE", "LUNORA_ORIGIN_URL", "LUNORA_RELAY_SECRET", "RESEND_API_KEY"]);

const files = (path: string): string[] =>
    statSync(path).isDirectory()
        ? readdirSync(path).flatMap((entry) => (/^(node_modules|_generated|locales|content)$/u.test(entry) ? [] : files(`${path}/${entry}`)))
        : /\.(?:[cm]?[jt]sx?|jsonc)$/u.test(path) && !/\.(?:test|gen|d)\.[jt]sx?$/u.test(path)
          ? [path]
          : [];

const sources = SOURCES.flatMap((path) => files(here(path))).map((file) => readFileSync(file, "utf8"));
const names = (text: string, pattern: RegExp): string[] => [...text.matchAll(pattern)].flatMap((match) => match.slice(1).filter((name) => name !== undefined));
const doc = readFileSync(here("../../docs/deploy-env.md"), "utf8");
const documented = new Set(names(doc, /^(?:\| |- )`([A-Z][A-Z0-9_]+)`/gmu));
const READS = [
    /\b\w*[eE]nv(?:ironment)?\b\??\.([A-Z][A-Z0-9_]+)\b/gu,
    /\b\w*[eE]nv\b\??\.?\[\s*["']([A-Z][A-Z0-9_]+)["']\s*\]/gu,
    /\breadEnv\([^,]*,\s*["']([A-Z][A-Z0-9_]+)["']/gu,
    /"(?:binding|name)":\s*"([A-Z][A-Z0-9_]+)"|"([A-Z][A-Z0-9_]+)":\s*""/gu,
];
const read = new Set(sources.flatMap((text) => READS.flatMap((pattern) => names(text, pattern))).filter((name) => !NOT_CONFIGURATION.has(name)));

describe("docs/deploy-env.md", () => {
    it("has a row or a bullet for every environment name the code reads and every binding of wrangler.jsonc", () => {
        expect([...read].filter((name) => !documented.has(name)).sort()).toStrictEqual([]);
    });

    it("lists only names that the code reads, or that READ_ELSEWHERE explains", () => {
        expect([...documented].filter((name) => !read.has(name) && !READ_ELSEWHERE.has(name)).sort()).toStrictEqual([]);
    });

    it("keeps READ_ELSEWHERE to names that are in the table and that no pattern finds", () => {
        expect([...READ_ELSEWHERE].filter((name) => !documented.has(name) || read.has(name)).sort()).toStrictEqual([]);
    });
});
