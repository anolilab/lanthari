import { describe, expect, it } from "vitest";

import { SCOPE_QUESTIONS, STANDARD_LINE } from "@/lib/site-check/a11y/scope-questions";

const FORMAL_ADDRESS = /\b(?:du|dein\w*|Sie|Ihr\w*|Ihnen)\b/;
const VERDICT = /\bBFSG (?:applies|does not apply)|\bis accessible\b|\bcomplies\b|\billegal\b|\bviolates\b|\bunlawful\b|\bstrictly necessary\b/i;
const HOOK = /BFSG|BGG/;
const COLON_HINGE = /: (?!\{)/;
const VERDICT_DE = /gilt für Sie|gilt nicht für|ist barrierefrei|rechtswidrig|verstößt|unzulässig|unbedingt erforderlich|illegal/i;

describe("the scope questions", () => {
    it("have a statute hook and both languages, and are numbered by a unique id", () => {
        expect(SCOPE_QUESTIONS.length).toBeGreaterThanOrEqual(10);
        expect(new Set(SCOPE_QUESTIONS.map((entry) => entry.id)).size).toBe(SCOPE_QUESTIONS.length);

        for (const entry of SCOPE_QUESTIONS) {
            expect(entry.hook, entry.id).toMatch(HOOK);
            expect(entry.question.de.trim(), entry.id).not.toBe("");
            expect(entry.question.en.trim(), entry.id).not.toBe("");
            expect(entry.touches.de.trim(), entry.id).not.toBe("");
            expect(entry.touches.en.trim(), entry.id).not.toBe("");
        }
    });

    it("touch the hooks of the research note: consumers, online contract, micro-enterprise, authority", () => {
        const hooks = SCOPE_QUESTIONS.map((entry) => entry.hook).join(" | ");

        for (const expected of ["§ 1 Abs. 3", "§ 2 Nr. 26", "§ 2 Nr. 17", "§ 2 Nr. 22", "Anlage 3 Nr. 1", "Anlage 1 Nr. 2 b)"]) {
            expect(hooks).toContain(expected);
        }
    });

    it("follow the German writing rules and give no verdict", () => {
        for (const entry of SCOPE_QUESTIONS) {
            for (const text of [entry.question.de, entry.touches.de]) {
                expect(text, entry.id).not.toMatch(FORMAL_ADDRESS);
                expect(text, entry.id).not.toContain(";");
                expect(text, entry.id).not.toContain('"');
                expect(text, entry.id).not.toMatch(COLON_HINGE);
                expect(text, entry.id).not.toMatch(VERDICT_DE);
            }

            for (const text of [entry.question.en, entry.touches.en]) {
                expect(text, entry.id).not.toMatch(VERDICT);
            }
        }
    });

    it("state the standard in the fixed words", () => {
        expect(STANDARD_LINE.en).toBe(
            "Neither the BFSG nor its ordinance names a standard. Under § 4 BFSG, conformity with the requirements is presumed where harmonised standards are met whose references are published in the Official Journal of the European Union. This check uses WCAG 2.1 AA as its baseline.",
        );
        expect(STANDARD_LINE.de).not.toContain(";");
        expect(STANDARD_LINE.de).toContain("WCAG 2.1 AA");
    });
});
