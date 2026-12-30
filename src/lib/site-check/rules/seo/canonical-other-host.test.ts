import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import canonicalOtherHost from "@/lib/site-check/rules/seo/canonical-other-host";
import { ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import { runRules } from "@/lib/site-check/rules/run-rules";

describe("seo-canonical-other-host", () => {
    it("reports a canonical address on another domain", () => {
        const findings = runRules([canonicalOtherHost], scan([pageAt("/", '<link rel="canonical" href="https://other.test/start">')]));

        expect(findings.map((finding) => finding.values)).toStrictEqual([{ canonical: "https://other.test/start", url: `${ORIGIN}/` }]);
        expect(findings[0]).toMatchObject({ kind: "measured", ruleId: "seo-canonical-other-host", severity: "medium", state: "found" });
    });

    it("stays silent for the same host, the www variant, a relative address and a missing canonical", () => {
        expect(
            runRules(
                [canonicalOtherHost],
                scan([
                    pageAt("/", '<link rel="canonical" href="https://example.test/">'),
                    pageAt("/a", '<link rel="canonical" href="https://www.example.test/a">'),
                    pageAt("/b", '<link rel="canonical" href="/b">'),
                    pageAt("/c", "<p>x</p>"),
                ]),
            ),
        ).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(canonicalOtherHost, [{ canonical: "https://other.test/", url: `${ORIGIN}/` }])).toStrictEqual([]);
    });
});
