import { describe, expect, it } from "vitest";

import { MAX_TEXT_BYTES, parsePageFacts } from "../../lunora/lib/engine";

const page = (over: Record<string, unknown> = {}) => {
    return { canonical: "https://a.test/", robots: "", status: 200, title: "Start", url: "https://a.test/", vendors: ["Meta"], ...over };
};
const facts = (over: Record<string, unknown> = {}) => {
    return { pages: [page()], texts: [], version: 1, ...over };
};
const bytes = (lines: readonly string[]): number => lines.reduce((sum, line) => sum + new TextEncoder().encode(line).length + 1, 0);

describe("reading the engine's page facts", () => {
    it("takes the shape the engine sends", () => {
        expect(parsePageFacts(facts({ texts: [{ kind: "privacy", lines: ["a", "b"], truncated: false, url: "https://a.test/datenschutz" }] }))).toStrictEqual({
            pages: [page()],
            texts: [{ kind: "privacy", lines: ["a", "b"], truncated: false, url: "https://a.test/datenschutz" }],
            version: 1,
        });
    });

    it("is undefined for an answer with no usable shape, so the check records and compares nothing", () => {
        for (const value of [undefined, null, "x", 1, {}, facts({ version: "1" }), facts({ version: 1.5 }), facts({ pages: {} }), facts({ texts: "x" })]) {
            expect(parsePageFacts(value)).toBeUndefined();
        }
    });

    it("leaves a malformed entry out on its own, never the whole list", () => {
        const parsed = parsePageFacts(facts({ pages: [page(), { status: 200 }, page({ url: 5 }), page({ status: 99 }), page({ status: 200.5 }), page({ url: `https://a.test/${"x".repeat(2100)}` }), "x", null, page({ url: "https://a.test/b" })] }));

        expect(parsed?.pages.map((entry) => entry.url)).toStrictEqual(["https://a.test/", "https://a.test/b"]);
    });

    it("takes the content facts as all or none: a page that lacks one, or has one of the wrong type, keeps its status alone", () => {
        const parsed = parsePageFacts(facts({ pages: [page({ canonical: undefined }), page({ title: 5, url: "https://a.test/b" }), page({ url: "https://a.test/c", vendors: ["Meta", 3] }), page({ robots: null, url: "https://a.test/d" })] }));

        expect(parsed?.pages).toStrictEqual([
            { status: 200, url: "https://a.test/" },
            { status: 200, url: "https://a.test/b" },
            { status: 200, url: "https://a.test/c" },
            { status: 200, url: "https://a.test/d" },
        ]);
    });

    it("cuts the pages at 400, a title at 300 characters, the vendors at 50 without repeats", () => {
        const parsed = parsePageFacts(facts({ pages: Array.from({ length: 500 }, (_, index) => page({ title: "t".repeat(400), url: `https://a.test/${index}`, vendors: Array.from({ length: 80 }, (__, number) => `V${number % 60}`) })) }));

        expect(parsed?.pages).toHaveLength(400);
        expect(parsed?.pages[0]?.title).toHaveLength(300);
        expect(parsed?.pages[0]?.vendors).toHaveLength(50);
    });

    it("keeps one text of each kind, the first, and leaves out a kind it does not know and a text with no line", () => {
        const text = (kind: string, lines: unknown[], url = "https://a.test/x") => ({ kind, lines, truncated: false, url });
        const parsed = parsePageFacts(facts({ texts: [text("privacy", ["eins"]), text("privacy", ["zwei"], "https://a.test/y"), text("imprint", ["drei"]), text("terms", ["vier"]), text("imprint", [])] }));

        expect(parsed?.texts.map((entry) => [entry.kind, entry.lines])).toStrictEqual([
            ["privacy", ["eins"]],
            ["imprint", ["drei"]],
        ]);
    });

    it("cuts a text at 64 KB, says so, and keeps whole lines", () => {
        const lines = Array.from({ length: 1500 }, (_, index) => `${String(index).padStart(5, "0")} ${"x".repeat(500)}`);
        const parsed = parsePageFacts(facts({ texts: [{ kind: "privacy", lines, truncated: false, url: "https://a.test/d" }] }));
        const [text] = parsed?.texts ?? [];

        expect(bytes(text?.lines ?? [])).toBeLessThanOrEqual(MAX_TEXT_BYTES);
        expect(text?.lines.length).toBeGreaterThan(50);
        expect(text?.lines.length).toBeLessThan(lines.length);
        expect(text?.lines.every((line) => line.length === 506)).toBe(true);
        expect(text?.truncated).toBe(true);
    });

    it("counts a multi-byte character as its bytes, not as one", () => {
        const lines = Array.from({ length: 700 }, () => "ä".repeat(60));
        const [text] = parsePageFacts(facts({ texts: [{ kind: "imprint", lines, truncated: false, url: "https://a.test/i" }] }))?.texts ?? [];

        expect(bytes(text?.lines ?? [])).toBeLessThanOrEqual(MAX_TEXT_BYTES);
        expect(text?.truncated).toBe(true);
    });

    it("cuts a line at 600 characters, drops empty and non-text lines, and keeps the truncated flag the engine set", () => {
        const [text] = parsePageFacts(facts({ texts: [{ kind: "privacy", lines: ["y".repeat(900), "", 5, "ok"], truncated: true, url: "https://a.test/d" }] }))?.texts ?? [];

        expect(text?.lines).toStrictEqual(["y".repeat(600), "ok"]);
        expect(text?.truncated).toBe(true);
    });
});
