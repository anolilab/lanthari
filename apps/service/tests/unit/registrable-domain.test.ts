import { describe, expect, it } from "vitest";

import engineRegistrableDomain from "../../../../src/lib/public-url/domain";
import { isAboutOtherSite, judgedOtherSite } from "../../lunora/lib/findings";
import { isOnOtherSite, registrableDomain } from "../../lunora/lib/registrable-domain";

const HOSTS = ["example.de", "www.example.de", "shop.example.de", "A.B.Example.DE.", "example.co.uk", "www.example.co.uk", "shop.example.com.au", "example.test", "127.0.0.1", "10.0.0.1", "[::1]", "localhost", "signin.other.example", "other.example"];

describe("the service's registrable domain", () => {
    it("is the engine's, on the same hosts", () => {
        for (const host of HOSTS) {
            expect(registrableDomain(host), host).toBe(engineRegistrableDomain(host));
        }
    });

    it("tells another website from the site's own, as the engine's `other-site` does", () => {
        expect(isOnOtherSite("kunde.example.de", "https://kunde.example.de/a")).toBe(false);
        expect(isOnOtherSite("kunde.example.de", "http://www.kunde.example.de/a")).toBe(false);
        expect(isOnOtherSite("www.kunde.example.de", "https://shop.kunde.example.de/a")).toBe(false);
        expect(isOnOtherSite("kunde.example.de", "https://signin.other.example/login")).toBe(true);
        expect(isOnOtherSite("kunde.example.de", "https://kunde.example.com/")).toBe(true);
        expect(isOnOtherSite("kunde.example.co.uk", "https://shop.kunde.example.co.uk/")).toBe(false);
        expect(isOnOtherSite("kunde.example.de", "not a url")).toBe(false);
    });

    it("finds a finding about another website by its page or its places", () => {
        expect(isAboutOtherSite({ page: "https://other.example/x", ruleId: "a" } as never, "kunde.example.de")).toBe(true);
        expect(isAboutOtherSite({ places: ["https://kunde.example.de/y", "https://other.example/x"], ruleId: "a" } as never, "kunde.example.de")).toBe(true);
        expect(isAboutOtherSite({ places: ["https://kunde.example.de/y"], ruleId: "a" } as never, "kunde.example.de")).toBe(false);
        expect(isAboutOtherSite({ ruleId: "a" } as never, "kunde.example.de")).toBe(false);
    });

    it("calls a check one of another website only when every finding with an address is about it", () => {
        const own = { page: "https://kunde.example.de/a" };
        const foreign = { page: "https://other.example/x" };

        expect(judgedOtherSite([foreign, { page: "https://other.example/y" }, {}], "kunde.example.de")).toBe(true);
        expect(judgedOtherSite([foreign, { places: ["https://other.example/z"] }], "kunde.example.de")).toBe(true);
        // A site whose imprint lives on a host of its own still was judged.
        expect(judgedOtherSite([own, foreign], "kunde.example.de")).toBe(false);
        expect(judgedOtherSite([own], "kunde.example.de")).toBe(false);
        // No address at all says nothing.
        expect(judgedOtherSite([{}], "kunde.example.de")).toBe(false);
        expect(judgedOtherSite([], "kunde.example.de")).toBe(false);
    });
});
