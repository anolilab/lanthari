import { describe, expect, it } from "vitest";

import { buttonColours, compositeLayers, contrastRatio, parseColour } from "@/lib/site-check/capture/colour";

const BLACK = { alpha: 1, blue: 0, green: 0, red: 0 };
const WHITE = { alpha: 1, blue: 255, green: 255, red: 255 };

describe("parseColour", () => {
    it("reads rgb and rgba in the comma and the space syntax", () => {
        expect(parseColour("rgb(0, 128, 255)")).toStrictEqual({ alpha: 1, blue: 255, green: 128, red: 0 });
        expect(parseColour("rgba(10, 20, 30, 0.5)")).toStrictEqual({ alpha: 0.5, blue: 30, green: 20, red: 10 });
        expect(parseColour("rgb(10 20 30 / 50%)")).toStrictEqual({ alpha: 0.5, blue: 30, green: 20, red: 10 });
    });

    it("reads color(srgb) and transparent", () => {
        expect(parseColour("color(srgb 1 0 0)")).toStrictEqual({ alpha: 1, blue: 0, green: 0, red: 255 });
        expect(parseColour("transparent")?.alpha).toBe(0);
    });

    it("does not read a colour in a form it does not know", () => {
        expect(parseColour("oklch(0.5 0.1 200)")).toBeUndefined();
        expect(parseColour("linear-gradient(red, blue)")).toBeUndefined();
        expect(parseColour("")).toBeUndefined();
    });
});

describe("contrastRatio", () => {
    it("is 21 for black on white and 1 for the same colour", () => {
        expect(contrastRatio(BLACK, WHITE)).toBe(21);
        expect(contrastRatio(WHITE, BLACK)).toBe(21);
        expect(contrastRatio(WHITE, WHITE)).toBe(1);
    });

    it("matches a known value: grey 767676 on white is 4.54", () => {
        expect(contrastRatio({ alpha: 1, blue: 0x76, green: 0x76, red: 0x76 }, WHITE)).toBeCloseTo(4.54, 2);
    });
});

describe("compositeLayers", () => {
    it("is white when there is no layer", () => {
        expect(compositeLayers([])).toStrictEqual(WHITE);
    });

    it("lets an opaque layer cover everything below", () => {
        expect(compositeLayers(["rgb(10, 20, 30)", "rgb(200, 200, 200)"])).toMatchObject({ blue: 30, green: 20, red: 10 });
    });

    it("mixes a half-transparent black over white into mid grey", () => {
        const mixed = compositeLayers(["rgba(0, 0, 0, 0.5)"]);

        expect(mixed?.red).toBeCloseTo(127.5, 5);
    });

    it("gives up when a layer cannot be read", () => {
        expect(compositeLayers(["oklch(0.5 0.1 200)"])).toBeUndefined();
    });
});

describe("buttonColours", () => {
    it("works out the contrast of white text on a dark button", () => {
        expect(buttonColours("rgb(255, 255, 255)", ["rgb(0, 0, 0)"])).toStrictEqual({ background: "rgb(0, 0, 0)", color: "rgb(255, 255, 255)", contrast: 21 });
    });

    it("sees through a transparent button to the layer behind it", () => {
        const colours = buttonColours("rgb(0, 0, 0)", ["rgba(0, 0, 0, 0)", "rgb(255, 255, 255)"]);

        expect(colours.contrast).toBe(21);
    });

    it("leaves the contrast out when a colour cannot be read, and keeps the text it was given", () => {
        expect(buttonColours("oklch(0.5 0.1 200)", ["rgb(0, 0, 0)"])).toStrictEqual({ background: "rgb(0, 0, 0)", color: "oklch(0.5 0.1 200)" });
    });
});
