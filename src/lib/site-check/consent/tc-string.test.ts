import { describe, expect, it } from "vitest";

import { decodeConsentString, decodeTcString } from "@/lib/site-check/consent/tc-string";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** Writes a TC String v2 Core String for the tests, independent of the decoder. */
const encode = (input: {
    cmpId?: number;
    isRange?: boolean;
    maxVendorId?: number;
    purposes?: readonly number[];
    rangeEntries?: ReadonlyArray<readonly [number, number | undefined]>;
    vendors?: readonly number[];
}): string => {
    const bits: number[] = [];
    const write = (value: number, count: number): void => {
        for (let index = count - 1; index >= 0; index -= 1) {
            bits.push((value >> index) & 1);
        }
    };

    write(2, 6);
    write(1, 36);
    write(1, 36);
    write(input.cmpId ?? 42, 12);
    write(3, 12);
    write(1, 6);
    write(0, 12);
    write(100, 12);
    write(4, 6);
    write(1, 1);
    write(0, 1);
    write(0, 12);
    let purposes = 0;

    for (const purpose of input.purposes ?? []) {
        purposes |= 1 << (24 - purpose);
    }

    write(purposes, 24);
    write(0, 24);
    write(0, 1);
    write(0, 12);
    write(input.maxVendorId ?? 3, 16);
    write(input.isRange === true ? 1 : 0, 1);

    if (input.isRange === true) {
        const entries = input.rangeEntries ?? [];

        write(entries.length, 12);

        for (const [start, end] of entries) {
            if (end === undefined) {
                write(0, 1);
                write(start, 16);
            } else {
                write(1, 1);
                write(start, 16);
                write(end, 16);
            }
        }
    } else {
        const vendors = new Set(input.vendors ?? []);
        const max = input.maxVendorId ?? 3;

        for (let vendor = 1; vendor <= max; vendor += 1) {
            write(vendors.has(vendor) ? 1 : 0, 1);
        }
    }

    while (bits.length % 6 !== 0) {
        bits.push(0);
    }

    let result = "";

    for (let index = 0; index < bits.length; index += 6) {
        let value = 0;

        for (let offset = 0; offset < 6; offset += 1) {
            value = (value << 1) | (bits[index + offset] ?? 0);
        }

        result += ALPHABET[value] ?? "";
    }

    return result;
};

describe("decodeTcString", () => {
    it("reads purposes, CMP and a vendor bitfield", () => {
        const decoded = decodeTcString(encode({ cmpId: 300, maxVendorId: 5, purposes: [1, 3], vendors: [2, 5] }));

        expect(decoded).toMatchObject({ cmpId: 300, purposeConsentIds: [1, 3], vendorConsentCount: 2, vendorListVersion: 100, tcfPolicyVersion: 4 });
    });

    it("counts vendor ranges", () => {
        const decoded = decodeTcString(
            encode({
                isRange: true,
                maxVendorId: 10,
                rangeEntries: [
                    [1, 3],
                    [7, undefined],
                ],
            }),
        );

        expect(decoded?.vendorConsentCount).toBe(4);
    });

    it("returns undefined for a non-v2 string, invalid base64 and a truncated string", () => {
        expect(decodeTcString("not-base64!!")).toBeUndefined();
        expect(decodeTcString(encode({}).slice(0, 8))).toBeUndefined();
        expect(decodeTcString("AAAA")).toBeUndefined();
    });

    it("reads the TCF section from a GPP string", () => {
        const tc = encode({ purposes: [2], vendors: [1] });

        expect(decodeConsentString(`DBABMA~${tc}~1YNN`)).toMatchObject({ purposeConsentIds: [2], vendorConsentCount: 1 });
    });
});
