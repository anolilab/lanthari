import { inspect } from "node:util";

import { describe, expect, it } from "vitest";

import {
    CHECK_HEADER_NAME,
    checkHeaderGrant,
    checkHeaderOf,
    CheckHeaderSecret,
    grantFor,
    headersForRequest,
    originsOf,
    withCheckHeader,
} from "@/lib/site-check/check-header";

/** A made-up value of the right shape: 43 characters, as 32 random bytes in base64url are. */
const VALUE = "Tq3x_madeUpValueForTestsOnly-0123456789abcd";

const secret = (): CheckHeaderSecret => new CheckHeaderSecret(VALUE);

describe("the header a request carries", () => {
    it("takes the fixed name and a value of 32 to 64 URL-safe characters, and nothing else", () => {
        const read = checkHeaderOf({ name: CHECK_HEADER_NAME, value: VALUE });

        expect(read).toBeInstanceOf(CheckHeaderSecret);
        expect((read as CheckHeaderSecret).reveal()).toBe(VALUE);
        expect(checkHeaderOf({ name: CHECK_HEADER_NAME, value: "a".repeat(32) })).toBeInstanceOf(CheckHeaderSecret);
        expect(checkHeaderOf({ name: CHECK_HEADER_NAME, value: "a".repeat(64) })).toBeInstanceOf(CheckHeaderSecret);
    });

    it("reads a missing field as none", () => {
        expect(checkHeaderOf(undefined)).toBeUndefined();
    });

    it.each([
        ["a value that is too short", { name: CHECK_HEADER_NAME, value: "a".repeat(31) }],
        ["a value that is too long", { name: CHECK_HEADER_NAME, value: "a".repeat(65) }],
        ["a value with a space", { name: CHECK_HEADER_NAME, value: `${"a".repeat(31)} ` }],
        ["a value with a line break", { name: CHECK_HEADER_NAME, value: `${"a".repeat(32)}\r\nx: y` }],
        ["a value with a character outside the alphabet", { name: CHECK_HEADER_NAME, value: `${"a".repeat(31)}+` }],
        ["a value that is no string", { name: CHECK_HEADER_NAME, value: 12_345 }],
        ["no value", { name: CHECK_HEADER_NAME }],
        ["another name", { name: "X-Other", value: VALUE }],
        ["the name in another case", { name: "x-lanthari-check", value: VALUE }],
        ["no name", { value: VALUE }],
        ["null", null],
        ["a string", VALUE],
        ["an array", [VALUE]],
    ])("refuses %s", (_label, sent) => {
        expect(checkHeaderOf(sent)).toBe("invalid");
    });
});

describe("what the value looks like when something prints it", () => {
    it("shows a mask when serialised, converted to text, printed or spread", () => {
        const held = secret();

        expect(JSON.stringify({ held })).not.toContain(VALUE);
        expect(String(held)).not.toContain(VALUE);
        expect(`${String(held)}`).not.toContain(VALUE);
        expect(inspect(held, { depth: 5, showHidden: true })).not.toContain(VALUE);
        expect(inspect({ nested: { held } }, { depth: 5 })).not.toContain(VALUE);
        expect(JSON.stringify({ ...held })).not.toContain(VALUE);
        expect(Object.values(held)).not.toContain(VALUE);
    });

    it("shows a mask for the grant too", () => {
        const grant = grantFor(secret(), "https://example.test");

        expect(JSON.stringify(grant)).not.toContain(VALUE);
        expect(inspect(grant, { depth: 5, showHidden: true })).not.toContain(VALUE);
        expect(String(grant)).not.toContain(VALUE);
    });
});

describe("the origins that receive the header", () => {
    it("are the verified host and its www twin, on https, on port 443", () => {
        expect([...originsOf("https://example.test")].sort()).toStrictEqual(["https://example.test", "https://www.example.test"]);
        expect([...originsOf("https://www.example.test")].sort()).toStrictEqual(["https://example.test", "https://www.example.test"]);
    });

    it("are https even when the verified address was typed with http: the start page then moves to https and gets it there", () => {
        expect([...originsOf("http://example.test")].sort()).toStrictEqual(["https://example.test", "https://www.example.test"]);
    });

    it("keep the port of the verified address, 443 when it names none", () => {
        expect([...originsOf("https://example.test:8443")].sort()).toStrictEqual(["https://example.test:8443", "https://www.example.test:8443"]);
        expect([...originsOf("https://example.test:443")].sort()).toStrictEqual(["https://example.test", "https://www.example.test"]);
        expect([...originsOf("http://example.test:80")].sort()).toStrictEqual(["https://example.test", "https://www.example.test"]);
    });

    it("are none for text that is no address", () => {
        expect(originsOf("not an address").size).toBe(0);
        expect(originsOf("").size).toBe(0);
    });

    it("give an address literal only itself", () => {
        expect([...originsOf("https://203.0.113.7")]).toStrictEqual(["https://203.0.113.7"]);
    });
});

describe("the decision for one address", () => {
    const grant = grantFor(secret(), "https://example.test");
    const gets = (url: string): boolean => grant.headerFor(url) !== undefined;

    it("gives the header to the verified host and its www twin over https, and says its name and value", () => {
        expect(grant.headerFor("https://example.test/")).toStrictEqual({ name: CHECK_HEADER_NAME, value: VALUE });
        expect(gets("https://example.test/a/b?c=d#e")).toBe(true);
        expect(gets("https://www.example.test/")).toBe(true);
        expect(gets("HTTPS://EXAMPLE.TEST/")).toBe(true);
        expect(grant.headerFor(new URL("https://example.test/x"))).toStrictEqual({ name: CHECK_HEADER_NAME, value: VALUE });
    });

    it("gives it to no other host", () => {
        expect(gets("https://other.test/")).toBe(false);
        expect(gets("https://example.test.other.test/")).toBe(false);
        expect(gets("https://other-example.test/")).toBe(false);
        expect(gets("https://cdn.example.test/")).toBe(false);
        expect(gets("https://www.www.example.test/")).toBe(false);
        expect(gets("https://example.test@other.test/")).toBe(false);
        expect(gets("https://other.test/?https://example.test/")).toBe(false);
        expect(gets("https://example.test.")).toBe(false);
    });

    it("gives it to no sibling on a shared suffix, which the check's own registrable-domain guess would count as one site", () => {
        const alice = grantFor(secret(), "https://alice.netlify.app");

        expect(alice.headerFor("https://alice.netlify.app/")).toBeDefined();
        expect(alice.headerFor("https://www.alice.netlify.app/")).toBeDefined();
        expect(alice.headerFor("https://bob.netlify.app/")).toBeUndefined();
        expect(alice.headerFor("https://netlify.app/")).toBeUndefined();
        expect(alice.headerFor("https://alice.netlify.app.evil.test/")).toBeUndefined();
    });

    it("gives it to no address over http, nor to another scheme", () => {
        expect(gets("http://example.test/")).toBe(false);
        expect(gets("http://www.example.test/")).toBe(false);
        expect(gets("ws://example.test/")).toBe(false);
        expect(gets("wss://example.test/")).toBe(false);
        expect(gets("ftp://example.test/")).toBe(false);
        expect(gets("data:text/plain,example.test")).toBe(false);
        expect(gets("blob:https://example.test/1234")).toBe(false);
    });

    it("gives it to no other port of the host", () => {
        expect(gets("https://example.test:8443/")).toBe(false);
        expect(gets("https://example.test:444/")).toBe(false);
        expect(gets("https://example.test:443/")).toBe(true);

        const custom = grantFor(secret(), "https://example.test:8443");

        expect(custom.headerFor("https://example.test:8443/")).toBeDefined();
        expect(custom.headerFor("https://www.example.test:8443/")).toBeDefined();
        expect(custom.headerFor("https://example.test/")).toBeUndefined();
    });

    it("gives it to nothing that is no address", () => {
        expect(gets("not an address")).toBe(false);
        expect(gets("")).toBe(false);
        expect(gets("//example.test/")).toBe(false);
    });
});

describe("the headers a paused browser request goes on with", () => {
    const grant = grantFor(secret(), "https://example.test");
    const asked = { accept: "*/*", cookie: "a=b" };

    it("adds the header for an address of the site and keeps every other header", () => {
        expect(headersForRequest(grant, "https://example.test/x", asked)).toStrictEqual([
            { name: "accept", value: "*/*" },
            { name: "cookie", value: "a=b" },
            { name: CHECK_HEADER_NAME, value: VALUE },
        ]);
    });

    it("leaves a request for another host as it is", () => {
        expect(headersForRequest(grant, "https://other.test/x", asked)).toBeUndefined();
    });

    it("takes a copy of the header out of a request for another host, in any case", () => {
        expect(headersForRequest(grant, "https://other.test/x", { ...asked, "x-lanthari-check": "page-set", "X-LANTHARI-CHECK": "again" })).toStrictEqual([
            { name: "accept", value: "*/*" },
            { name: "cookie", value: "a=b" },
        ]);
    });

    it("puts the header in once for the site, whatever copy the request carried", () => {
        const list = headersForRequest(grant, "https://example.test/x", { ...asked, "x-lanthari-check": "page-set" });

        expect(list?.filter(({ name }) => name.toLowerCase() === "x-lanthari-check")).toStrictEqual([{ name: CHECK_HEADER_NAME, value: VALUE }]);
    });
});

describe("what a check may give its site", () => {
    const grant = grantFor(secret(), "https://example.test");

    it("is there inside the check and nowhere outside it", async () => {
        expect(checkHeaderGrant()).toBeUndefined();
        await withCheckHeader(grant, async () => {
            await Promise.resolve();
            expect(checkHeaderGrant()).toBe(grant);
        });
        expect(checkHeaderGrant()).toBeUndefined();
    });

    it("is none for a check that sends none, also inside another check that does", async () => {
        await withCheckHeader(grant, async () => {
            await withCheckHeader(undefined, async () => {
                await Promise.resolve();
                expect(checkHeaderGrant()).toBeUndefined();
            });
            expect(checkHeaderGrant()).toBe(grant);
        });
    });
});
