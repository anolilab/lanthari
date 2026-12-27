import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, HTML_HEADERS, ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import noCompression from "@/lib/site-check/rules/technical/no-compression";
import { runRules } from "@/lib/site-check/rules/run-rules";

const bigBody = goodHtml("", `<p>${"a".repeat(4096)}</p>`);

describe("technical-no-compression", () => {
    it("reports an uncompressed start page", () => {
        const findings = runRules([noCompression], scan([pageAt("/", bigBody)]));

        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({ kind: "measured", ruleId: "technical-no-compression", state: "found", values: { url: `${ORIGIN}/` } });
    });

    it("stays silent for a compressed start page and for a tiny document", () => {
        expect(runRules([noCompression], scan([pageAt("/", bigBody, { headers: { ...HTML_HEADERS, "content-encoding": "br" } })]))).toStrictEqual([]);
        expect(runRules([noCompression], scan([pageAt("/", "<p>klein</p>")]))).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(noCompression, [{ sizeKb: 5, url: `${ORIGIN}/` }])).toStrictEqual([]);
    });
});
