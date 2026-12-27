import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import metaDescriptionDuplicate from "@/lib/site-check/rules/seo/meta-description-duplicate";
import { runRules } from "@/lib/site-check/rules/run-rules";

const described = (text: string): string => `<meta name="description" content="${text}">`;

describe("seo-meta-description-duplicate", () => {
    it("reports a description that two pages share once, naming the pages", () => {
        const findings = runRules(
            [metaDescriptionDuplicate],
            scan([pageAt("/", described("Wir beraten Sie")), pageAt("/a", described(" wir beraten  sie ")), pageAt("/b", described("Kontakt aufnehmen"))]),
        );

        expect(findings.map((finding) => finding.values)).toStrictEqual([{ count: 2, listedDe: "/, /a", listedEn: "/, /a", quote: "Wir beraten Sie" }]);
        expect(findings[0]).toMatchObject({
            group: "seo",
            kind: "measured",
            page: `${ORIGIN}/`,
            ruleId: "seo-meta-description-duplicate",
            severity: "low",
            state: "found",
        });
        expect(findings[0]?.comparedWith).toStrictEqual([`${ORIGIN}/a`]);
    });

    it("does not report a page as a duplicate of its own language variant, but a page of another path as one", () => {
        const findings = runRules(
            [metaDescriptionDuplicate],
            scan([
                pageAt("/", described("Beschreibung")),
                pageAt("/?locale=de", described("Beschreibung"), { role: "sample" }),
                pageAt("/team", described("Gleich"), { role: "sample" }),
                pageAt("/team?locale=de", described("Gleich"), { role: "sample" }),
                pageAt("/kontakt", described("Gleich"), { role: "sample" }),
            ]),
        );

        expect(findings.map((finding) => finding.values.listedEn)).toStrictEqual(["/kontakt, /team"]);
    });

    it("never counts pages without a description as sharing one", () => {
        expect(runRules([metaDescriptionDuplicate], scan([pageAt("/", "<p>x</p>"), pageAt("/a", described("  ")), pageAt("/b", "<p>y</p>")]))).toStrictEqual(
            [],
        );
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(metaDescriptionDuplicate, [{ count: 2, listedDe: "/, /a", listedEn: "/, /a", quote: "x" }])).toStrictEqual([]);
    });
});
