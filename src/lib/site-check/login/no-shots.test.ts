import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/**
 * The logged-in step never takes a picture: what it reads is behind a login, and an image of such a page would hold personal data. The
 * capture is reached only through the scan of a site's own pages (`scan-site.server.ts`), and the step reads its pages with `scanPage`, which has no
 * such option. This holds the step to it, so a later change cannot add an image without this test failing.
 */

const source = readFileSync(new URL("logged-in.server.ts", import.meta.url), "utf8");

describe("the logged-in step and pictures", () => {
    it("does not use the capture of the accessibility scan, and takes no screenshot of its own", () => {
        expect(source).not.toMatch(/shots\.server|addShots/);
        expect(source).not.toMatch(/\.screenshot\(/);
    });
});
