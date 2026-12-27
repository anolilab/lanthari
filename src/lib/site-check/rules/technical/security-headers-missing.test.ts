import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, HTML_HEADERS, ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import securityHeadersMissing from "@/lib/site-check/rules/technical/security-headers-missing";
import { runRules } from "@/lib/site-check/rules/run-rules";

const PLAIN = "http:";
const allHeaders = {
    ...HTML_HEADERS,
    "content-security-policy": "default-src 'self'; frame-ancestors 'none'",
    "permissions-policy": "camera=()",
    "referrer-policy": "strict-origin-when-cross-origin",
    "strict-transport-security": "max-age=31536000",
    "x-content-type-options": "nosniff",
};

describe("technical-security-headers-missing", () => {
    it("lists the headers the start page does not send", () => {
        const findings = runRules(
            [securityHeadersMissing],
            scan([pageAt("/", goodHtml(), { headers: { ...HTML_HEADERS, "x-content-type-options": "nosniff" } })]),
        );

        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({
            group: "technical",
            kind: "measured",
            ruleId: "technical-security-headers-missing",
            state: "found",
            stepKey: "technical-basics",
            values: {
                count: 5,
                missing: "Strict-Transport-Security, Content-Security-Policy, X-Frame-Options, Referrer-Policy, Permissions-Policy",
                url: `${ORIGIN}/`,
            },
        });
    });

    it("counts X-Frame-Options as covered by frame-ancestors, and HSTS as missing on plain HTTP", () => {
        const findings = runRules(
            [securityHeadersMissing],
            scan([
                pageAt("/", goodHtml(), {
                    finalUrl: `${PLAIN}//example.test/`,
                    headers: { ...allHeaders, "content-security-policy": "frame-ancestors 'none'" },
                }),
            ]),
        );

        expect(findings[0]?.values).toMatchObject({ count: 1, missing: "Strict-Transport-Security" });
    });

    it("stays silent when every header is present", () => {
        expect(runRules([securityHeadersMissing], scan([pageAt("/", goodHtml(), { headers: allHeaders })]))).toStrictEqual([]);
    });

    it("reports not tested when the start page did not answer", () => {
        const findings = runRules([securityHeadersMissing], scan([], { incomplete: [{ reason: "timeout", role: "start", url: `${ORIGIN}/` }] }));

        expect(findings.map((finding) => finding.state)).toStrictEqual(["not-tested"]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(securityHeadersMissing, [{ count: 5, missing: "Referrer-Policy", url: `${ORIGIN}/` }])).toStrictEqual([]);
    });
});
