import { describe, expect, it } from "vitest";

import { decodeList, parseSiteList } from "../../lunora/lib/site-list";

const plain = (text: string) => parseSiteList(text).map(({ address, client, name, problem }) => [address, name, client, problem]);

describe("a list of websites", () => {
    it("is one website per line, with a name and a client after a comma, a semicolon or a tab", () => {
        const expected = [
            ["bergmann.de", "Bergmann Fahrräder", "Bergmann GmbH", undefined],
            ["https://reichl.de/shop", "", "", undefined],
        ];

        expect(plain("bergmann.de, Bergmann Fahrräder, Bergmann GmbH\nhttps://reichl.de/shop")).toEqual(expected);
        expect(plain("bergmann.de;Bergmann Fahrräder;Bergmann GmbH\r\nhttps://reichl.de/shop;;\r\n")).toEqual(expected);
        expect(plain("\uFEFFbergmann.de\tBergmann Fahrräder\tBergmann GmbH\n\n  \nhttps://reichl.de/shop")).toEqual(expected);
    });

    it("may start with a header, in any order", () => {
        expect(plain("Kunde;Website;Name\nBergmann GmbH;bergmann.de;Laden")).toEqual([["bergmann.de", "Laden", "Bergmann GmbH", undefined]]);
        expect(plain("URL\nbergmann.de")).toEqual([["bergmann.de", "", "", undefined]]);
    });

    it("reads quoted cells with separators, quotes and line breaks in them, and keeps the line numbers", () => {
        const rows = parseSiteList('a.de;"Meier; ""Söhne""";\n"b.de";"zwei\nZeilen";\nc.de');

        expect(rows.map(({ line, name }) => [line, name])).toEqual([
            [1, 'Meier; "Söhne"'],
            [2, "zwei Zeilen"],
            [4, ""],
        ]);
    });

    it("says what is wrong with a row, and leaves the others alone", () => {
        expect(plain("a.de\nhttp://A.de/x\nkein host\n,Name\n10.0.0.1\nb.de,Name,Kunde,mehr\nc.de").map((row) => row[3])).toEqual([undefined, "twice", "invalid", "empty", "ip", "columns", undefined]);
        expect(plain(`a.de,${"n".repeat(121)}\nb.de,,${"k".repeat(121)}`).map((row) => row[3])).toEqual(["name-long", "client-long"]);
    });

    it("treats www as a website of its own, as the proof does", () => {
        expect(parseSiteList("example.de\nwww.example.de").map(({ host, problem }) => [host, problem])).toEqual([
            ["example.de", undefined],
            ["www.example.de", undefined],
        ]);
    });

    it("is empty for an empty text", () => {
        expect(parseSiteList("")).toEqual([]);
        expect(parseSiteList(" \n\n")).toEqual([]);
    });

    it("reads a file in UTF-8 and one in Windows-1252", () => {
        expect(decodeList(new TextEncoder().encode("Müller").buffer)).toBe("Müller");
        expect(decodeList(new Uint8Array([0x4d, 0xfc, 0x6c, 0x6c, 0x65, 0x72]).buffer)).toBe("Müller");
    });
});
