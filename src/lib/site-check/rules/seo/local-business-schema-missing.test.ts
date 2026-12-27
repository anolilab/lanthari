import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import localBusinessSchemaMissing from "@/lib/site-check/rules/seo/local-business-schema-missing";
import { runRules } from "@/lib/site-check/rules/run-rules";

const address = "<address>Musterstraße 12, 78467 Konstanz</address>";
const markup = (type: string): string => `<script type="application/ld+json">{"@type":"${type}"}</script>`;

describe("seo-local-business-schema-missing", () => {
    it("reports a site that shows an address without local-business data, once", () => {
        const findings = runRules(
            [localBusinessSchemaMissing],
            scan([pageAt("/", goodHtml("", `<h1>x</h1>${address}`)), pageAt("/kontakt", goodHtml("", address))]),
        );

        expect(findings.map((finding) => finding.values)).toStrictEqual([{ count: 2, url: `${ORIGIN}/` }]);
        expect(findings[0]).toMatchObject({ kind: "heuristic", ruleId: "seo-local-business-schema-missing", state: "found" });
    });

    it("recognises an address in running text", () => {
        expect(runRules([localBusinessSchemaMissing], scan([pageAt("/", "<p>Besuchen Sie uns in der Hauptstraße 5 in 78467 Konstanz.</p>")]))).toHaveLength(1);
    });

    it("stays silent with local-business data on any page, or when no address is shown", () => {
        expect(runRules([localBusinessSchemaMissing], scan([pageAt("/", goodHtml(markup("Restaurant"), address)), pageAt("/a", "<p>x</p>")]))).toStrictEqual(
            [],
        );
        expect(runRules([localBusinessSchemaMissing], scan([pageAt("/", goodHtml(markup("Organization"), "<p>Kein Ort</p>"))]))).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(localBusinessSchemaMissing, [{ count: 2, url: `${ORIGIN}/` }])).toStrictEqual([]);
    });
});
