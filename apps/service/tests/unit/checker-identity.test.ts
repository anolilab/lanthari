import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { CHECKER_NAME, CHECKER_PAGE, CHECKER_USER_AGENT } from "~/lib/checker-identity";

const engine = readFileSync(new URL("../../../../src/lib/site-check/fetch.server.ts", import.meta.url), "utf8");

describe("the way the check names itself", () => {
    it("is the same on the checking-terms page and in the engine", () => {
        expect(engine).toContain(`const CHECKER_URL = "${CHECKER_PAGE}";`);
        expect(engine).toContain("const USER_AGENT = `" + CHECKER_NAME + "/1.0 (+${CHECKER_URL})`;");
        expect(CHECKER_USER_AGENT).toBe(`${CHECKER_NAME}/1.0 (+${CHECKER_PAGE})`);
    });

    it("is the user agent the blog post for site owners quotes, in both languages", () => {
        for (const file of ["so-liest-lanthari-deine-website.mdx", "so-liest-lanthari-deine-website.en.mdx"]) {
            expect(readFileSync(new URL(`../../content/blog/${file}`, import.meta.url), "utf8"), file).toContain(`\`${CHECKER_USER_AGENT}\``);
        }
    });
});
