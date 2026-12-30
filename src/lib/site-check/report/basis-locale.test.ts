import { describe, expect, it } from "vitest";

import { buildReport } from "@/lib/site-check/report/model";
import { SAMPLE_PAGES_CHECKED, SAMPLE_SCANNED_ON, SAMPLE_SITE, sampleFindings, sampleRules, sampleSteps } from "@/lib/site-check/report/sample";
import { REGISTRIES } from "@/lib/site-check/rules/counts";
import type { Basis, Finding } from "@/lib/site-check/types";

const CONVENTION: Basis = { kind: "convention", reference: "Zwei Klicks als Richtwert", referenceEn: "Two clicks as a guide" };
const STATUTE: Basis = { kind: "statute", reference: "DDG § 5 Abs. 1", url: "https://example.test/ddg" };

const reportIn = (locale: "de" | "en") => {
    const [first, ...rest] = sampleFindings;
    const finding: Finding | undefined = first && { ...first, basis: [CONVENTION, STATUTE] };

    return buildReport(finding ? [finding, ...rest] : rest, {
        locale,
        pagesChecked: SAMPLE_PAGES_CHECKED,
        rules: sampleRules,
        scannedOn: SAMPLE_SCANNED_ON,
        site: SAMPLE_SITE,
        steps: sampleSteps,
    });
};

describe("the language of a source reference", () => {
    it("shows the English reference of a source in the English report, in findings and in the source list", () => {
        const model = reportIn("en");
        const references = [
            ...model.sources.map((source) => source.reference),
            ...model.groups.flatMap((entry) => entry.findings.flatMap((finding) => finding.basis.map((basis) => basis.reference))),
        ];

        expect(references).toContain("Two clicks as a guide");
        expect(references).not.toContain("Zwei Klicks als Richtwert");
    });

    it("keeps the German reference in the German report", () => {
        const references = reportIn("de").sources.map((source) => source.reference);

        expect(references).toContain("Zwei Klicks als Richtwert");
        expect(references).not.toContain("Two clicks as a guide");
    });

    it("keeps a citation in German in the German report, gives the English report its English form, and does not leak the extra fields into the model", () => {
        expect(reportIn("de").sources.map((source) => source.reference)).toContain("DDG § 5 Abs. 1");
        expect(reportIn("en").sources.map((source) => source.reference)).toContain("DDG § 5 para. 1 (German Digital Services Act)");

        for (const locale of ["de", "en"] as const) {
            expect(reportIn(locale).sources.every((source) => !("referenceEn" in source) && !("referenceDe" in source))).toBe(true);
        }
    });
});

describe("the English form of a statute or a piece of guidance", () => {
    const english = (reference: string, kind: Basis["kind"] = "statute") =>
        buildReport(
            sampleFindings.slice(0, 1).map((finding) => {
                return { ...finding, basis: [{ kind, reference }] };
            }),
            { locale: "en", pagesChecked: 1, rules: sampleRules, scannedOn: SAMPLE_SCANNED_ON, site: SAMPLE_SITE, steps: sampleSteps },
        ).sources[0]?.reference;

    it("turns the German words of the locator into English, keeps the abbreviation and the numbers, and says what the abbreviation stands for", () => {
        expect(english("BGB § 356a Abs. 1")).toBe("BGB § 356a para. 1 (German Civil Code)");
        expect(english("DDG § 5 Abs. 1 Nr. 3, 5, 7 und 8")).toBe("DDG § 5 para. 1 no. 3, 5, 7 and 8 (German Digital Services Act)");
        expect(english("DSGVO Art. 13 Abs. 1 Buchstabe a")).toBe("DSGVO Art. 13 para. 1 point a (General Data Protection Regulation)");
        expect(english("BFSG § 3 Abs. 1 mit BFSGV § 12 Nr. 3")).toBe(
            "BFSG § 3 para. 1 with BFSGV § 12 no. 3 (Ordinance to the Accessibility Strengthening Act; Accessibility Strengthening Act)",
        );
        expect(english("Verordnung (EU) 2024/3228 Art. 1 und Art. 2 Abs. 1")).toBe("Regulation (EU) 2024/3228 Art. 1 and Art. 2 para. 1");
        expect(english("DSK, Orientierungshilfe Digitale Dienste, Version 1.2 (Stand November 2024), Rz. 121-122", "guidance")).toBe(
            "DSK, Orientierungshilfe Digitale Dienste, version 1.2 (as of November 2024), margin no. 121-122 (German Data Protection Conference; guidance on digital services)",
        );
    });

    it("leaves a source that is English already as it is, and the German report in German", () => {
        expect(english("Sitemaps documentation", "guidance")).toBe("Sitemaps documentation");
    });

    it("shows the German reference of a source that is English by origin in the German report only", () => {
        const source: Basis = { kind: "guidance", reference: "axe-core API documentation", referenceDe: "axe-core, API-Dokumentation" };
        const [first, ...rest] = sampleFindings;
        const referencesIn = (locale: "de" | "en") =>
            buildReport(first ? [{ ...first, basis: [source] }, ...rest] : rest, {
                locale,
                pagesChecked: SAMPLE_PAGES_CHECKED,
                rules: sampleRules,
                scannedOn: SAMPLE_SCANNED_ON,
                site: SAMPLE_SITE,
                steps: sampleSteps,
            }).sources.map((entry) => entry.reference);

        expect(referencesIn("de")).toContain("axe-core, API-Dokumentation");
        expect(referencesIn("en")).toContain("axe-core API documentation");
    });
});

describe("the sources of the rules", () => {
    /** A citation of a German text: `reference-en.ts` turns its locator words into English, so it needs no wording of its own. */
    const GERMAN_CITATION = /^(?:DSK|EuGH)[ ,]/u;

    it("each have a wording for the language they are not written in, so no report mixes the two", () => {
        const missing = REGISTRIES.flat().flatMap((rule) =>
            rule.basis
                .filter(
                    (basis) =>
                        basis.kind !== "statute" &&
                        basis.referenceDe === undefined &&
                        basis.referenceEn === undefined &&
                        !GERMAN_CITATION.test(basis.reference),
                )
                .map((basis) => `${rule.id}: ${basis.reference}`),
        );

        expect(missing).toEqual([]);
    });
});
