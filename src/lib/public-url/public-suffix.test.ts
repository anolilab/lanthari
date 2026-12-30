import { describe, expect, it } from "vitest";

import { registrableDomain } from "@/lib/public-url/public-suffix";

describe("registrableDomain", () => {
    it.each([
        ["example.com", "example.com"],
        ["www.example.com", "example.com"],
        ["a.b.c.example.com", "example.com"],
        ["blog.uni-x.de", "uni-x.de"],
        ["shop.example.co.uk", "example.co.uk"],
        ["example.co.uk", "example.co.uk"],
        ["www.example.com.au", "example.com.au"],
        ["www.example.co.jp", "example.co.jp"],
    ])("takes the public suffix plus one label: %s is %s", (host, expected) => {
        expect(registrableDomain(host)).toBe(expected);
    });

    it("knows suffixes of several labels that a short fixed list of second-level labels (co, com, org, ...) does not", () => {
        expect(registrableDomain("www.example.nom.es")).toBe("example.nom.es");
        expect(registrableDomain("www.example.asn.au")).toBe("example.asn.au");
        expect(registrableDomain("www.example.id.au")).toBe("example.id.au");
    });

    describe("shared suffixes of the private section", () => {
        it.each([
            ["site.netlify.app", "site.netlify.app"],
            ["www.site.netlify.app", "site.netlify.app"],
            ["user.github.io", "user.github.io"],
            ["a.b.user.github.io", "user.github.io"],
        ])("count as suffixes by default: %s is %s", (host, expected) => {
            expect(registrableDomain(host)).toBe(expected);
        });

        it("are not two sites in one: two names under one shared suffix differ", () => {
            expect(registrableDomain("one.github.io")).not.toBe(registrableDomain("two.github.io"));
        });

        it("count as part of the registered domain when they are switched off", () => {
            expect(registrableDomain("www.site.netlify.app", { privateSuffixes: false })).toBe("netlify.app");
            expect(registrableDomain("user.github.io", { privateSuffixes: false })).toBe("github.io");
            expect(registrableDomain("shop.example.co.uk", { privateSuffixes: false })).toBe("example.co.uk");
        });
    });

    describe("spelling", () => {
        it("reads upper case as lower case", () => {
            expect(registrableDomain("WWW.Example.CO.UK")).toBe("example.co.uk");
        });

        it("ignores one trailing dot", () => {
            expect(registrableDomain("www.example.co.uk.")).toBe("example.co.uk");
            expect(registrableDomain("example.com.")).toBe("example.com");
        });

        it("reads a name in Unicode as its punycode form, so both spellings are one domain", () => {
            expect(registrableDomain("www.müller.de")).toBe("xn--mller-kva.de");
            expect(registrableDomain("www.xn--mller-kva.de")).toBe("xn--mller-kva.de");
            expect(registrableDomain("BÜCHER.shop.example.co.uk")).toBe("example.co.uk");
        });

        it("keeps an internationalised suffix whole", () => {
            expect(registrableDomain("www.beispiel.xn--p1ai")).toBe("beispiel.xn--p1ai");
            expect(registrableDomain("www.пример.рф")).toBe("xn--e1afmkfd.xn--p1ai");
        });
    });

    describe("a host without a registrable domain is returned as it is", () => {
        it.each([
            ["93.184.216.34", "93.184.216.34"],
            ["127.0.0.1", "127.0.0.1"],
            ["[2606:4700:4700::1111]", "2606:4700:4700::1111"],
            ["2606:4700:4700::1111", "2606:4700:4700::1111"],
            ["localhost", "localhost"],
            ["LOCALHOST.", "localhost"],
            ["intranet", "intranet"],
            ["com", "com"],
            ["co.uk", "co.uk"],
            ["github.io", "github.io"],
            ["", ""],
        ])("%j gives %j", (host, expected) => {
            expect(registrableDomain(host)).toBe(expected);
        });

        it("does not cut an address into labels", () => {
            expect(registrableDomain("10.20.30.40")).toBe("10.20.30.40");
        });
    });

    describe("a label that does not pass a hostname check", () => {
        it.each([
            ["x-.shop.example.co.uk", "example.co.uk"],
            ["x_-.example.com", "example.com"],
            ["-x.example.com", "example.com"],
            ["a_b.example.com", "example.com"],
            ["x-.shop.example.netlify.app", "example.netlify.app"],
        ])("still finds the domain: %s is %s", (host, expected) => {
            expect(registrableDomain(host)).toBe(expected);
        });

        it("still finds the registered domain with the private section switched off", () => {
            expect(registrableDomain("x-.shop.example.co.uk", { privateSuffixes: false })).toBe("example.co.uk");
            expect(registrableDomain("x-.shop.example.netlify.app", { privateSuffixes: false })).toBe("netlify.app");
        });
    });

    describe("wildcard and exception rules of the list", () => {
        it("takes a label more for a wildcard suffix: every name under `*.ck` is a suffix", () => {
            expect(registrableDomain("www.shop.something.ck")).toBe("shop.something.ck");
            expect(registrableDomain("something.ck")).toBe("something.ck");
        });

        it("takes an exception to a wildcard as a domain: `www.ck` is registrable", () => {
            expect(registrableDomain("www.ck")).toBe("www.ck");
            expect(registrableDomain("a.b.www.ck")).toBe("www.ck");
        });

        it("applies the wildcard of `*.kobe.jp` and its exception `city.kobe.jp`", () => {
            expect(registrableDomain("a.b.kobe.jp")).toBe("a.b.kobe.jp");
            expect(registrableDomain("x.city.kobe.jp")).toBe("city.kobe.jp");
        });
    });
});
