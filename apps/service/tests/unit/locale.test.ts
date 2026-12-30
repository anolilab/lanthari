import { describe, expect, it } from "vitest";

import pickAcceptedLocale from "../../src/lib/intl/accept-language";
import chooseLocale from "../../src/lib/intl/choose-locale";
import getLocaleFromRequest from "../../src/lib/intl/server";

const SUPPORTED = ["de", "en"];

const request = (headers: Record<string, string>): Request => new Request("https://service.test/legal-notice", { headers });

describe("locale detection", () => {
    it("defaults to German when nothing says otherwise", () => {
        expect(getLocaleFromRequest(request({}))).toBe("de");
    });

    it("follows the Accept-Language header when there is no cookie", () => {
        expect(getLocaleFromRequest(request({ "accept-language": "en-GB,en;q=0.9,de;q=0.5" }))).toBe("en");
        expect(getLocaleFromRequest(request({ "accept-language": "de-AT,de;q=0.9,en;q=0.5" }))).toBe("de");
    });

    it("lets the cookie win over the header", () => {
        expect(getLocaleFromRequest(request({ "accept-language": "de-DE,de;q=0.9", cookie: "locale=en" }))).toBe("en");
        expect(getLocaleFromRequest(request({ "accept-language": "en-US,en;q=0.9", cookie: "other=1; locale=de" }))).toBe("de");
    });

    it("ignores a cookie that is not a supported locale", () => {
        expect(getLocaleFromRequest(request({ "accept-language": "en", cookie: "locale=fr" }))).toBe("en");
        expect(getLocaleFromRequest(request({ cookie: "locale=__proto__" }))).toBe("de");
    });

    it("falls back to German for languages it has no catalog for", () => {
        expect(getLocaleFromRequest(request({ "accept-language": "fr-FR,fr;q=0.9,*;q=0.5" }))).toBe("de");
    });

    it("takes the highest quality, then the header order", () => {
        expect(pickAcceptedLocale("en;q=0.4,de;q=0.8", SUPPORTED)).toBe("de");
        expect(pickAcceptedLocale("en,de", SUPPORTED)).toBe("en");
        expect(pickAcceptedLocale("de;q=0,en;q=0.1", SUPPORTED)).toBe("en");
    });

    it("applies the order cookie, header, default", () => {
        const base = { acceptedLanguages: "", cookieLocale: undefined, defaultLocale: "de", supported: SUPPORTED };

        expect(chooseLocale(base)).toBe("de");
        expect(chooseLocale({ ...base, acceptedLanguages: "en" })).toBe("en");
        expect(chooseLocale({ ...base, acceptedLanguages: "en", cookieLocale: "de" })).toBe("de");
    });
});
