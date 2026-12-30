import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import tlsModern from "@/lib/site-check/rules/technical/tls-modern";
import { runRules } from "@/lib/site-check/rules/run-rules";

describe("technical-tls-modern", () => {
    it("reports ok for TLS 1.3", () => {
        const findings = runRules([tlsModern], scan([pageAt("/", goodHtml(), { tls: "TLSv1.3" })]));

        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({ ruleId: "technical-tls-modern", severity: "ok", state: "ok", values: { tls: "TLS 1.3" } });
    });

    it("stays silent for TLS 1.2 and for a page without TLS", () => {
        expect(runRules([tlsModern], scan([pageAt("/", goodHtml(), { tls: "TLSv1.2" })]))).toStrictEqual([]);
        expect(runRules([tlsModern], scan([pageAt("/", goodHtml())]))).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(tlsModern, [{ tls: "TLS 1.3" }])).toStrictEqual([]);
    });
});
