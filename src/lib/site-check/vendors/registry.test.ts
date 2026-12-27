import { describe, expect, it } from "vitest";

import type { VendorEntry } from "@/lib/site-check/vendors/registry";
import { lookupHost, matchHost, vendorRegistry } from "@/lib/site-check/vendors/registry";

const source = { readOn: "2026-11-27", url: "https://vendor.example.test/docs" };

const entry = (vendor: string, hosts: string[]): VendorEntry => {
    return { confidence: "confirmed", hosts, role: "other", source, vendor };
};

const fixtures = [
    entry("Exact", ["cdn.example.test"]),
    entry("Suffix", ["*.example.test"]),
    entry("Deep", ["*.eu.example.test"]),
    entry("Other", ["other.test"]),
];

const HTTPS_URL = /^https:\/\/[^\s/]+\/\S*$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const HOST_PATTERN = /^(\*\.)?[\da-z][\d.a-z-]*\.[a-z][\da-z-]*$/;

const vendorFor = (host: string) => matchHost(fixtures, host)?.vendor;

describe("matchHost", () => {
    it("matches an exact host", () => {
        expect(vendorFor("other.test")).toBe("Other");
    });

    it("matches a suffix pattern at any depth but not the bare domain", () => {
        expect(vendorFor("www.example.test")).toBe("Suffix");
        expect(vendorFor("a.b.example.test")).toBe("Suffix");
        expect(vendorFor("example.test")).toBeUndefined();
    });

    it("prefers an exact host over a suffix and a longer suffix over a shorter one", () => {
        expect(vendorFor("cdn.example.test")).toBe("Exact");
        expect(vendorFor("x.eu.example.test")).toBe("Deep");
    });

    it("is not fooled by look-alike hosts", () => {
        expect(vendorFor("evil-example.test")).toBeUndefined();
        expect(vendorFor("www.evil-example.test")).toBeUndefined();
        expect(vendorFor("example.test.evil.test")).toBeUndefined();
        expect(vendorFor("notother.test")).toBeUndefined();
        expect(vendorFor("other.test.evil.test")).toBeUndefined();
    });

    it("ignores letter case and a trailing dot", () => {
        expect(vendorFor("WWW.Example.TEST.")).toBe("Suffix");
        expect(vendorFor("")).toBeUndefined();
    });
});

describe("vendorRegistry", () => {
    it("gives every entry a vendor, a role, a confidence, an https source and a read date", () => {
        for (const item of vendorRegistry) {
            const label = item.hosts.join(",");

            expect(item.vendor.trim(), label).not.toBe("");
            expect(item.hosts.length, label).toBeGreaterThan(0);
            expect(["confirmed", "unconfirmed"], label).toContain(item.confidence);
            expect(item.source.url, label).toMatch(HTTPS_URL);
            expect(item.source.readOn, label).toMatch(ISO_DATE);
        }
    });

    it("lists lower-case hosts or `*.` suffix patterns, each only once", () => {
        const all = vendorRegistry.flatMap((item) => item.hosts);

        for (const host of all) {
            expect(host, host).toMatch(HOST_PATTERN);
            expect(host, host).toBe(host.toLowerCase());
        }

        expect(new Set(all).size).toBe(all.length);
    });

    it("keeps unconfirmed entries to a minority and names their vendor", () => {
        const unconfirmed = vendorRegistry.filter((item) => item.confidence === "unconfirmed");

        expect(unconfirmed.length).toBeLessThan(vendorRegistry.length / 2);
        expect(vendorRegistry.length).toBeGreaterThanOrEqual(25);
    });

    it("looks every seeded host up through lookupHost and rejects look-alikes of it", () => {
        for (const item of vendorRegistry) {
            for (const pattern of item.hosts) {
                const base = pattern.startsWith("*.") ? pattern.slice(2) : pattern;
                const host = base === pattern ? pattern : `sub.${base}`;

                expect(lookupHost(host)?.vendor, host).toBe(item.vendor);
                expect(lookupHost(host.toUpperCase())?.vendor, host).toBe(item.vendor);
                expect(lookupHost(`evil-${base}`), `evil-${base}`).toBeUndefined();
                expect(lookupHost(`${base}.evil.test`), `${base}.evil.test`).toBeUndefined();
            }
        }

        expect(lookupHost("unknown.example.test")).toBeUndefined();
    });

    it("returns confirmed and unconfirmed entries as they are", () => {
        const confirmed = vendorRegistry.find((item) => item.confidence === "confirmed");
        const unconfirmed = vendorRegistry.find((item) => item.confidence === "unconfirmed");

        expect(lookupHost(confirmed?.hosts[0]?.replace("*.", "sub.") ?? "")?.confidence).toBe("confirmed");
        expect(lookupHost(unconfirmed?.hosts[0]?.replace("*.", "sub.") ?? "")?.confidence).toBe("unconfirmed");
    });
});
