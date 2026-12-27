import { describe, expect, it } from "vitest";

import { createHostLedger, hostLedger, withHostLedger } from "@/lib/site-check/host-ledger";

describe("the host ledger", () => {
    it("remembers that a site asked to be left alone, for the apex and the www spelling alike, and for no other site", () => {
        const ledger = createHostLedger();

        ledger.stop("https://example.test/", "rate-limited");

        expect(ledger.stopped("https://www.example.test/seite")).toBe("rate-limited");
        expect(ledger.stopped("http://example.test:8080/")).toBe("rate-limited");
        expect(ledger.browserStopped("https://example.test/")).toBe("rate-limited");
        expect(ledger.stopped("https://other.test/")).toBeUndefined();
    });

    it("remembers the host a site's start page led to, with the first reason only", () => {
        const ledger = createHostLedger();

        ledger.stop("https://example.test/", "other-site", "signin.other.test");
        ledger.stop("https://example.test/", "other-site", "later.other.test");

        expect(ledger.stopped("https://www.example.test/")).toBe("other-site");
        expect(ledger.leadsTo("https://example.test/seite")).toBe("signin.other.test");
        expect(ledger.leadsTo("https://other.test/")).toBeUndefined();
    });

    it("keeps the first reason", () => {
        const ledger = createHostLedger();

        ledger.stop("https://example.test/", "redirects");
        ledger.stop("https://example.test/", "rate-limited");

        expect(ledger.stopped("https://example.test/")).toBe("redirects");
    });

    it("keeps only the browsers from a site whose page loops, and not the page loader", () => {
        const ledger = createHostLedger();

        ledger.loop("https://example.test/");

        expect(ledger.browserStopped("https://www.example.test/seite")).toBe("redirects");
        expect(ledger.stopped("https://example.test/")).toBeUndefined();
        expect(ledger.browserStopped("https://other.test/")).toBeUndefined();
    });

    it("is the ledger of the check that runs inside withHostLedger, and none outside", async () => {
        expect(hostLedger()).toBeUndefined();

        const inside = await withHostLedger(async () => {
            await Promise.resolve();

            return hostLedger();
        });

        expect(inside).toBeDefined();
        expect(hostLedger()).toBeUndefined();
    });

    it("gives two checks that run at once a ledger each", async () => {
        const [first, second] = await Promise.all([withHostLedger(async () => hostLedger()), withHostLedger(async () => hostLedger())]);

        expect(first).not.toBe(second);
    });
});
