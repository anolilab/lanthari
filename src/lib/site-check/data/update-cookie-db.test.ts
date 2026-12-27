import { describe, expect, it } from "vitest";

import { parseCsv, toEntries } from "../../../../scripts/update-cookie-db.mjs";

const HEADER =
    "ID,Platform,Category,Cookie / Data Key name,Domain,Description,Retention period,Data Controller,User Privacy & GDPR Rights Portals,Wildcard match";

const row = (...cells: string[]) => cells.join(",");

describe("update-cookie-db parser", () => {
    it("reads quoted commas, doubled quotes, line breaks in quotes, CRLF and a BOM", () => {
        const csv = `﻿a,"b,c","say ""hi""","line\r\nbreak"\r\nd,e,f,g\r\n`;

        expect(parseCsv(csv)).toStrictEqual([
            ["a", "b,c", 'say "hi"', "line\r\nbreak"],
            ["d", "e", "f", "g"],
        ]);
    });

    it("throws when a quoted field never ends", () => {
        expect(() => parseCsv('a,"b')).toThrow("quoted field");
    });

    it("keeps only the fields the classifier uses, falls back to the platform and drops exact duplicates", () => {
        const csv = [
            HEADER,
            row("1", "Tool", "Analytics", "_x", "", '"A, long description"', "1 year", "Vendor A", "https://example.test/", "0"),
            row("2", "Tool", "Analytics", "_x", "", "other text", "1 year", "Vendor A", "https://example.test/", "0"),
            row("3", "Platform B", "Marketing", "pre_", "", "", "session", "", "", "1"),
        ].join("\n");

        expect(toEntries(csv)).toStrictEqual([
            { category: "Analytics", name: "_x", retention: "1 year", vendor: "Vendor A" },
            { category: "Marketing", name: "pre_", retention: "session", vendor: "Platform B", wildcard: true },
        ]);
    });

    it("fails on a changed header, an unknown category and a short row", () => {
        expect(() => toEntries("ID,Name\n1,x")).toThrow("header changed");
        expect(() => toEntries([HEADER, row("1", "T", "Cookies", "_x", "", "", "", "V", "", "0")].join("\n"))).toThrow("Unknown category");
        expect(() => toEntries([HEADER, "1,2,3"].join("\n"))).toThrow("columns");
    });
});
