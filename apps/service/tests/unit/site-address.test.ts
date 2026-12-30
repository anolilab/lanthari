import { describe, expect, it } from "vitest";

import { normalizeSiteAddress, sameOriginPath } from "../../lunora/lib/site-address";

describe("normalizeSiteAddress", () => {
    it.each([
        ["example.de", "https://example.de"],
        ["  Beispiel-Shop.DE/start?x=1#top ", "https://beispiel-shop.de"],
        ["http://www.example.de/", "https://www.example.de"],
        ["https://example.de.", "https://example.de"],
        ["https://bücher.de/katalog", "https://xn--bcher-kva.de"],
    ])("%s -> %s", (input, origin) => {
        const result = normalizeSiteAddress(input);

        expect(result).toMatchObject({ ok: true, origin });
    });

    it.each([
        ["", "empty"],
        ["   ", "empty"],
        ["https://user:pw@example.de", "credentials"],
        ["https://example.de:8443", "port"],
        ["https://192.168.0.10", "ip"],
        ["https://[::1]/", "ip"],
        ["https://2130706433/", "ip"],
        ["localhost", "internal"],
        ["intranet", "internal"],
        ["printer.local", "internal"],
        ["ftp://example.de", "scheme"],
        ["https://exa mple.de", "invalid"],
    ])("refuses %j (%s)", (input, problem) => {
        expect(normalizeSiteAddress(input)).toEqual({ ok: false, problem });
    });
});

describe("sameOriginPath", () => {
    const origin = "https://example.de";

    it("accepts paths and same-origin URLs, keeps the query", () => {
        expect(sameOriginPath(origin, "/checkout")).toBe("/checkout");
        expect(sameOriginPath(origin, "https://example.de/kontakt?a=1")).toBe("/kontakt?a=1");
        expect(sameOriginPath(origin, "impressum")).toBe("/impressum");
    });

    it("refuses another host, scheme-relative hosts and empty input", () => {
        expect(sameOriginPath(origin, "https://evil.example/x")).toBeUndefined();
        expect(sameOriginPath(origin, "//evil.example/x")).toBeUndefined();
        expect(sameOriginPath(origin, "")).toBeUndefined();
        expect(sameOriginPath(origin, `/${"a".repeat(600)}`)).toBeUndefined();
    });
});
