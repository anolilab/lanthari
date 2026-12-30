import { describe, expect, it } from "vitest";

import { formatMessage, MissingValueError, placeholdersOf, truncateQuote } from "@/lib/site-check/message";

describe("formatMessage", () => {
    it("splits a template into text and code segments and fills the values", () => {
        expect(formatMessage("`{url}` hat {count} H1-Elemente.", { count: 4, url: "https://example.test/" })).toStrictEqual([
            { kind: "code", value: "https://example.test/" },
            { kind: "text", value: " hat 4 H1-Elemente." },
        ]);
    });

    it("keeps a value that looks like markup as plain text", () => {
        const segments = formatMessage("Titel: {title}", { title: "<img src=x onerror=alert(1)>" });

        expect(segments).toStrictEqual([{ kind: "text", value: "Titel: <img src=x onerror=alert(1)>" }]);
    });

    it("does not read backticks or braces inside a value as template syntax", () => {
        expect(formatMessage("{value}", { value: "`code` {count}" })).toStrictEqual([{ kind: "text", value: "`code` {count}" }]);
    });

    it("picks the singular word for the value 1 and the plural word for any other value", () => {
        const template = "{count} {count:error|errors} on {pages} {pages:page|pages}";

        expect(formatMessage(template, { count: 1, pages: 1 })).toStrictEqual([{ kind: "text", value: "1 error on 1 page" }]);
        expect(formatMessage(template, { count: 0, pages: 8 })).toStrictEqual([{ kind: "text", value: "0 errors on 8 pages" }]);
    });

    it("throws for a placeholder without a value", () => {
        expect(() => formatMessage("{missing}", {})).toThrow(MissingValueError);
    });

    it("lists the placeholders of a template once each", () => {
        expect(placeholdersOf("{a} und {b} und {a}")).toStrictEqual(["a", "b"]);
    });
});

describe("truncateQuote", () => {
    it("collapses whitespace and leaves a short quote alone", () => {
        expect(truncateQuote("  zwei \n  Zeilen ")).toBe("zwei Zeilen");
    });

    it("cuts at the limit and marks the cut", () => {
        const cut = truncateQuote("x".repeat(500));

        expect(cut).toHaveLength(200);
        expect(cut.endsWith("…")).toBe(true);
    });
});
