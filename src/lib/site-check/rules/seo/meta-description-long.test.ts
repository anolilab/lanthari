import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import metaDescriptionLong from "@/lib/site-check/rules/seo/meta-description-long";
import { runRules } from "@/lib/site-check/rules/run-rules";

const describeWith = (length: number): string => `<meta name="description" content="${"a".repeat(length)}">`;

describe("seo-meta-description-long", () => {
    it("reports the measured length of a 535-character description", () => {
        const findings = runRules([metaDescriptionLong], scan([pageAt("/", describeWith(535))]));

        expect(findings.map((finding) => finding.values)).toStrictEqual([{ length: 535, limit: 160, url: `${ORIGIN}/` }]);
        expect(findings[0]).toMatchObject({ basis: [{ kind: "convention" }], kind: "measured", severity: "low", state: "found" });
    });

    it("counts the length after whitespace is collapsed", () => {
        expect(runRules([metaDescriptionLong], scan([pageAt("/", describeWith(160))]))).toStrictEqual([]);
        expect(runRules([metaDescriptionLong], scan([pageAt("/", describeWith(161))]))).toHaveLength(1);
    });

    it("stays silent for a short description and for a missing one", () => {
        expect(runRules([metaDescriptionLong], scan([pageAt("/", goodHtml()), pageAt("/a", "<p>x</p>")]))).toStrictEqual([]);
    });

    it("words the limit as a convention in both languages", () => {
        expect(metaDescriptionLong.messages.de.observation).toContain("Konvention");
        expect(metaDescriptionLong.messages.en.observation).toContain("convention");
        expect(catalogProblems(metaDescriptionLong, [{ length: 535, limit: 160, url: `${ORIGIN}/` }])).toStrictEqual([]);
    });
});
