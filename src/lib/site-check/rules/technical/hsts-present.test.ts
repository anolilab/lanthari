import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, HTML_HEADERS, ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import hstsPresent from "@/lib/site-check/rules/technical/hsts-present";
import { runRules } from "@/lib/site-check/rules/run-rules";

const PLAIN = "http:";

describe("technical-hsts-present", () => {
    it("reports ok with the measured value", () => {
        const findings = runRules(
            [hstsPresent],
            scan([pageAt("/", goodHtml(), { headers: { ...HTML_HEADERS, "strict-transport-security": "max-age=63072000; includeSubDomains" } })]),
        );

        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({
            ruleId: "technical-hsts-present",
            severity: "ok",
            state: "ok",
            values: { url: `${ORIGIN}/`, value: "max-age=63072000; includeSubDomains" },
        });
    });

    it("stays silent without the header and on plain HTTP", () => {
        expect(runRules([hstsPresent], scan([pageAt("/", goodHtml())]))).toStrictEqual([]);
        expect(
            runRules(
                [hstsPresent],
                scan([
                    pageAt("/", goodHtml(), { finalUrl: `${PLAIN}//example.test/`, headers: { ...HTML_HEADERS, "strict-transport-security": "max-age=1" } }),
                ]),
            ),
        ).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(hstsPresent, [{ url: `${ORIGIN}/`, value: "max-age=1" }])).toStrictEqual([]);
    });
});
