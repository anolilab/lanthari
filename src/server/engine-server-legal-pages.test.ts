import { describe, expect, it } from "vitest";

import { parseInput } from "@/server/engine-server";

const BASE = "https://example.test";

describe("the legal pages an owner named in a check request", () => {
    it("keeps paths and http(s) addresses for the imprint and the privacy policy", () => {
        const input = parseInput({
            legalPageUrls: { imprint: "/impressum?stand=1", privacy: "https://www.example.test/datenschutz" },
            url: BASE,
        });

        expect(input?.legalPageUrls).toStrictEqual({ imprint: "/impressum?stand=1", privacy: "https://www.example.test/datenschutz" });
    });

    it("drops entries of another shape or scheme, and leaves the field out when none is left", () => {
        const fromScheme = parseInput({ legalPageUrls: { imprint: "javascript:alert(1)", privacy: 7 }, url: BASE });
        const fromShape = parseInput({ legalPageUrls: ["/impressum"], url: BASE });
        const none = parseInput({ url: BASE });

        expect(fromScheme).toBeDefined();
        expect(fromScheme?.legalPageUrls).toBeUndefined();
        expect(fromShape).toBeDefined();
        expect(fromShape?.legalPageUrls).toBeUndefined();
        expect(none).toBeDefined();
        expect(none?.legalPageUrls).toBeUndefined();
    });
});
