import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import titleSiteNameOnly from "@/lib/site-check/rules/seo/title-site-name-only";
import { runRules } from "@/lib/site-check/rules/run-rules";

describe("seo-title-site-name-only", () => {
    it("reports a title equal to og:site_name or to the host name", () => {
        const findings = runRules(
            [titleSiteNameOnly],
            scan([
                pageAt("/", '<title>Muster GmbH</title><meta property="og:site_name" content="Muster GmbH">'),
                pageAt("/a", "<title>Example</title>"),
                pageAt("/b", "<title>example.test</title>"),
            ]),
        );

        expect(findings.map((finding) => finding.values)).toStrictEqual([
            { quote: "Muster GmbH", url: `${ORIGIN}/` },
            { quote: "Example", url: `${ORIGIN}/a` },
            { quote: "example.test", url: `${ORIGIN}/b` },
        ]);
    });

    it("stays silent when the title says more than the site name", () => {
        expect(
            runRules(
                [titleSiteNameOnly],
                scan([
                    pageAt("/", '<title>Beratung | Muster GmbH</title><meta property="og:site_name" content="Muster GmbH">'),
                    pageAt("/a", "<title>Kontakt</title>"),
                    pageAt("/b", "<p>x</p>"),
                ]),
            ),
        ).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(titleSiteNameOnly, [{ quote: "Example", url: `${ORIGIN}/` }])).toStrictEqual([]);
    });
});
