import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { LEGAL_COPIES } from "../../src/lib/legal-copies";
import { localeOfPublicPath, twinOfPublicPath } from "../../src/lib/sections";

/**
 * The English reading copies of the privacy policy and the terms. The German text is binding. When it changes, `SOURCE` no longer matches: bring the
 * change into the English copy, then put the new hash here. The facts are compared on their own, so a number or an article cannot go missing.
 */
const SOURCE: Record<string, string> = {
    "/privacy": "c0427fc1883832fa",
    "/terms": "60cf5e4d0f62d99e",
};

const textOf = (path: string): string => {
    const source = readFileSync(new URL(`../../src/routes${path}.tsx`, import.meta.url), "utf8");

    return source.slice(source.indexOf("intro=")).replaceAll(/className="[^"]*"/gu, "").replaceAll(/\s+/gu, " ");
};

const MONTHS: Record<string, string> = { December: "12", Dezember: "12", September: "9" };

/** Every number of a text, dates and thousands written alike, sorted. */
const numbersOf = (text: string): string[] =>
    [
        ...text
            .replaceAll(/(\d{1,2})\.? (Dezember|December|September)/gu, (_match, day: string, month: string) => `${day} ${MONTHS[month] ?? month}`)
            .replaceAll(/(\d)[.,](\d{3})\b/gu, "$1$2")
            .matchAll(/\d+/gu),
    ]
        .map((match) => match[0])
        .toSorted();

const linksOf = (text: string): string[] => [...text.matchAll(/<code>[^<]+<\/code>|href="[^"]+"|\{OPERATOR_\w+\}/gu)].map((match) => match[0]).toSorted();

describe.each(LEGAL_COPIES)("the English reading copy of $de", ({ de, en }) => {
    const german = textOf(de);
    const english = textOf(en.replace("/en/", "/en."));

    it("was made from the German text as it is now", () => {
        expect(createHash("sha256").update(german).digest("hex").slice(0, 16)).toBe(SOURCE[de]);
    });

    it("has the same sections, numbers, links and addresses", () => {
        expect(english.split('title: "')).toHaveLength(german.split('title: "').length);
        expect(numbersOf(english)).toStrictEqual(numbersOf(german));
        expect(linksOf(english)).toStrictEqual(linksOf(german));
    });

    it("says that it is a translation, and each page leads to the other", () => {
        expect(english).toContain(`translationOf="${de}"`);
        expect(readFileSync(new URL(`../../src/routes${de}.tsx`, import.meta.url), "utf8")).toContain(`englishCopy="${en}"`);
        expect(localeOfPublicPath(en)).toBe("en");
        expect(localeOfPublicPath(de)).toBeUndefined();
        expect(twinOfPublicPath(de, "en")).toBe(en);
        expect(twinOfPublicPath(en, "de")).toBe(de);
    });
});
