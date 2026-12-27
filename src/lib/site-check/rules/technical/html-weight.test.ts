import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import htmlWeight from "@/lib/site-check/rules/technical/html-weight";
import { runRules } from "@/lib/site-check/rules/run-rules";

describe("technical-html-weight", () => {
    it("reports the measured size of a heavy start page", () => {
        const findings = runRules([htmlWeight], scan([pageAt("/", goodHtml("", `<p>${"a".repeat(600 * 1024)}</p>`))]));

        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({ kind: "measured", ruleId: "technical-html-weight", state: "found", values: { limit: 500, url: `${ORIGIN}/` } });
        expect(Number(findings[0]?.values.sizeKb)).toBeGreaterThan(600);
    });

    it("stays silent for a page of ordinary size", () => {
        expect(runRules([htmlWeight], scan([pageAt("/", goodHtml("", `<p>${"a".repeat(100 * 1024)}</p>`))]))).toStrictEqual([]);
    });

    it("has a complete catalog and words the limit as a convention", () => {
        expect(catalogProblems(htmlWeight, [{ limit: 500, sizeKb: 612, url: `${ORIGIN}/` }])).toStrictEqual([]);
        expect(htmlWeight.messages.de.observation).toContain("Konvention");
    });
});
