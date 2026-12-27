import { describe, expect, it } from "vitest";

import { isChallengePage } from "@/lib/site-check/capture/challenge";

const page = { hasMarker: false, headers: {}, status: 200, textLength: 4000, title: "Start" };

describe("isChallengePage", () => {
    it("lets an ordinary page through", () => {
        expect(isChallengePage(page)).toBe(false);
    });

    it("recognises the challenge header", () => {
        expect(isChallengePage({ ...page, headers: { "cf-mitigated": "challenge" } })).toBe(true);
    });

    it("recognises a marker element", () => {
        expect(isChallengePage({ ...page, hasMarker: true })).toBe(true);
    });

    it("recognises the shared title on a short page or an error status", () => {
        expect(isChallengePage({ ...page, textLength: 200, title: "Just a moment..." })).toBe(true);
        expect(isChallengePage({ ...page, status: 403, title: "Attention Required! | Example" })).toBe(true);
    });

    it("leaves a long page with such a title alone", () => {
        expect(isChallengePage({ ...page, title: "Just a moment, the story of a clock" })).toBe(false);
    });
});
