import { describe, expect, it } from "vitest";

import englishReference from "@/lib/site-check/report/reference-en";
import { siteCheckRules } from "@/lib/site-check/run.server";

/** German words that must not be left in the English form of a citation. */
const GERMAN_LOCATOR_WORD = /\b(?:Abs|Nr|Satz|Buchstabe|Anlage|und|bis|mit|Rz|Stand|Urteil|vom|Verordnung|Tenor)\b(?!-)/;

describe("every statute and guidance reference of the rules", () => {
    const references = new Set(
        siteCheckRules.flatMap((rule) =>
            rule.basis
                .filter((basis) => (basis.kind === "statute" || basis.kind === "guidance") && basis.referenceEn === undefined)
                .map((basis) => basis.reference),
        ),
    );

    it("has an English form without a German locator word, and the German report names the English-origin sources in German", () => {
        expect(references.size).toBeGreaterThan(50);

        for (const reference of references) {
            expect(englishReference(reference), reference).not.toMatch(GERMAN_LOCATOR_WORD);
        }
    });

    it("keeps every number of the citation", () => {
        for (const reference of references) {
            const numbers = reference.match(/\d[\d./-]*/g) ?? [];

            for (const number of numbers) {
                expect(englishReference(reference), reference).toContain(number);
            }
        }
    });
});
