import { describe, expect, it } from "vitest";

import { hostOf, partyOfHost, registrableSiteOf } from "@/lib/site-check/capture/party";

describe("registrableSiteOf", () => {
    it("takes the registrable domain of the address", () => {
        expect(registrableSiteOf("https://www.example.test/path")).toBe("example.test");
        expect(registrableSiteOf("https://shop.example.co.uk/")).toBe("example.co.uk");
    });

    it("keeps an IP address whole", () => {
        expect(registrableSiteOf("http://127.0.0.1:8080/")).toBe("127.0.0.1");
    });

    it("falls back to the text when it is not an address", () => {
        expect(registrableSiteOf("example.test")).toBe("example.test");
    });
});

describe("partyOfHost", () => {
    const site = "example.test";

    it("counts subdomains of the site as first party", () => {
        expect(partyOfHost("example.test", site)).toBe("first");
        expect(partyOfHost("cdn.example.test", site)).toBe("first");
        expect(partyOfHost("a.b.example.test", site)).toBe("first");
    });

    it("counts another registrable domain as third party", () => {
        expect(partyOfHost("tracker.test", site)).toBe("third");
        expect(partyOfHost("example.test.tracker.test", site)).toBe("third");
        expect(partyOfHost("notexample.test", site)).toBe("third");
    });

    it("reads a cookie domain with a leading dot", () => {
        expect(partyOfHost(".example.test", site)).toBe("first");
        expect(partyOfHost(".tracker.test", site)).toBe("third");
    });

    it("knows the two-part public suffixes it lists", () => {
        expect(partyOfHost("cdn.example.co.uk", "example.co.uk")).toBe("first");
        expect(partyOfHost("other.co.uk", "example.co.uk")).toBe("third");
    });
});

describe("hostOf", () => {
    it("returns the host, or undefined for text that is not an address", () => {
        expect(hostOf("https://a.example.test:8443/x")).toBe("a.example.test");
        expect(hostOf("not a url")).toBeUndefined();
    });
});
