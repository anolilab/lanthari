/* eslint-disable no-secrets/no-secrets -- sample markup, not secrets */
import { describe, expect, it } from "vitest";

import { around, buttonTexts, fold, labelKey } from "@/lib/site-check/shop/text";

describe("fold", () => {
    it("lowers the case and reduces umlauts and ß to one letter, so the length stays", () => {
        expect(fold("Verträge hier kündigen ÄÖÜ ß")).toBe("vertrage hier kundigen aou s");
        expect(fold("Größe")).toHaveLength("Größe".length);
    });
});

describe("labelKey", () => {
    it("keeps the words of a label and drops punctuation and arrows", () => {
        expect(labelKey("Vertrag widerrufen »")).toBe("vertrag widerrufen");
        expect(labelKey("  Verträge   hier kündigen! ")).toBe("vertrage hier kundigen");
    });
});

describe("buttonTexts", () => {
    it("reads button elements and submit inputs, without inner markup", () => {
        const html =
            '<button class="a">In den <span>Warenkorb</span></button><input type="submit" value="Jetzt bestellen"><input type="text" value="nein"><BUTTON>Weiter &amp; zurück</BUTTON>';

        expect(buttonTexts(html)).toStrictEqual(["In den Warenkorb", "Weiter & zurück", "Jetzt bestellen"]);
    });

    it("stops at a button that is never closed instead of reading to the end", () => {
        const html = `<button>${"x".repeat(5000)}`;

        expect(buttonTexts(html)[0]?.length).toBeLessThanOrEqual(300);
    });

    it("reads a page of many buttons that are never closed in one pass, and stops at a cap", () => {
        const html = "<button>x".repeat(50_000);
        const started = performance.now();
        const labels = buttonTexts(html);

        expect(labels.length).toBeLessThanOrEqual(500);
        expect(performance.now() - started).toBeLessThan(2000);
    });

    it("does not take a link for a button", () => {
        expect(buttonTexts('<a href="/x">Vertrag widerrufen</a>')).toStrictEqual([]);
    });
});

describe("around", () => {
    it("returns the text around a match with its whitespace collapsed", () => {
        expect(around("aa  bb\n cc MATCH dd  ee", 11, 5, 4)).toBe("cc MATCH dd");
    });
});
