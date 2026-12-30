import { describe, expect, it } from "vitest";

import { DEFAULT_LEGAL_AREA, isLegalArea, LEGAL_AREAS, suggestLegalArea } from "@/lib/site-check/legal-area";
import {
    DEFAULT_LEGAL_AREA as SERVICE_DEFAULT,
    LEGAL_AREAS as SERVICE_AREAS,
    suggestLegalArea as serviceSuggestion,
} from "../../../apps/service/lunora/lib/legal-area";

describe("the legal area a domain ending suggests", () => {
    it.each([
        ["example.at", "at"],
        ["www.example.at", "at"],
        ["EXAMPLE.AT", "at"],
        ["example.at.", "at"],
        ["example.ch", "ch"],
        ["shop.example.ch", "ch"],
        ["example.de", "de"],
        ["example.com", "de"],
        ["example.test", "de"],
        ["at.example.com", "de"],
        ["example.chat", "de"],
        ["format", "de"],
    ])("suggests for %s the area %s", (host, area) => {
        expect(suggestLegalArea(host)).toBe(area);
    });

    it("is a suggestion only: it is a function of the host and holds no state that could apply it", () => {
        expect(DEFAULT_LEGAL_AREA).toBe("de");
        expect(suggestLegalArea.length).toBe(1);
    });

    it("knows the three areas and nothing else", () => {
        expect(["at", "ch", "de"].every((area) => isLegalArea(area))).toBe(true);
        expect(["AT", "fr", "", undefined, null, 1].some((value) => isLegalArea(value))).toBe(false);
    });

    it("is the same in the service, which keeps its own copy: the areas, the default and the suggestion", () => {
        expect(SERVICE_AREAS).toEqual(LEGAL_AREAS);
        expect(SERVICE_DEFAULT).toBe(DEFAULT_LEGAL_AREA);

        for (const host of ["example.at", "www.example.ch", "example.de", "example.com", "example.chat", "EXAMPLE.AT.", ""]) {
            expect(serviceSuggestion(host), host).toBe(suggestLegalArea(host));
        }
    });
});
