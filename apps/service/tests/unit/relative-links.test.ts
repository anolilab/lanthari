import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const COMPONENTS = fileURLToPath(new URL("../../src/components", import.meta.url));

const sources = (directory: string): string[] =>
    readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const path = join(directory, entry.name);

        return entry.isDirectory() ? sources(path) : entry.name.endsWith(".tsx") ? [path] : [];
    });

/** A literal `href` that is none of: an absolute path, a fragment, a query, a scheme (`https:`, `mailto:`, `tel:`). */
const BARE = /\bhref=(?:"(?![/#?]|[a-z][a-z0-9+.-]*:)([^"]*)"|\{"(?![/#?]|[a-z][a-z0-9+.-]*:)([^"]*)"\})/g;

describe("the links of the components", () => {
    it("never use a bare relative href, which resolves against the page the reader is on", () => {
        const found = sources(COMPONENTS).flatMap((file) => [...readFileSync(file, "utf8").matchAll(BARE)].map((match) => `${file.replace(`${COMPONENTS}/`, "")}: href="${match[1] ?? match[2]}"`));

        expect(found).toStrictEqual([]);
    });
});
