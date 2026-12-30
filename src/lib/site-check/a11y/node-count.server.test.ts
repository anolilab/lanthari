import { describe, expect, it } from "vitest";

import { scanPage } from "@/lib/site-check/a11y/run.server";
import { batchPagesOf } from "@/server/engine-accessibility";

/**
 * A page's answer can hold any number as the count of elements of a rule. The scanner keeps it as one the engine's own check for the pages of a
 * batch takes (a safe integer), so one odd count never makes the engine refuse the whole list of a run.
 */

const ORIGIN = "https://example.test";

const pageAnswering = (nodeCount: number) => {
    const pass = {
        inapplicable: [],
        incomplete: [],
        passes: ["html-has-lang"],
        violations: [{ id: "image-alt", impact: "critical", nodeCount, nodes: [{ selector: "img", snippet: "<img>" }] }],
    };

    return { evaluate: async () => [pass, pass], url: () => `${ORIGIN}/a` } as never;
};

describe("the count of elements of a rule in a scan", () => {
    it.each([1e20, Number.MAX_VALUE, 2 ** 53, -5, 1.9])("is kept as a safe integer the batch check accepts (%s)", async (nodeCount) => {
        const page = await scanPage(pageAnswering(nodeCount), "rotation");

        expect(page.state).toBe("scanned");

        const count = page.baseline.violations[0]?.nodeCount ?? -1;

        expect(Number.isSafeInteger(count)).toBe(true);
        expect(count).toBeGreaterThanOrEqual(1);
        expect(batchPagesOf([JSON.parse(JSON.stringify(page))], ORIGIN)).toHaveLength(1);
    });

    it("leaves an ordinary count as it is", async () => {
        expect((await scanPage(pageAnswering(12), "rotation")).baseline.violations[0]?.nodeCount).toBe(12);
    });
});
