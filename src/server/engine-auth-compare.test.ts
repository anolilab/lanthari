import { beforeEach, describe, expect, it, vi } from "vitest";

import { isSignedLength, isSignedRequest, signBody, signLength } from "@/server/engine-auth";

const { compare } = vi.hoisted(() => ({ compare: vi.fn() }));

vi.mock(import("node:crypto"), async (importOriginal) => {
    const original = await importOriginal();

    return {
        ...original,
        timingSafeEqual: (...given: Parameters<typeof original.timingSafeEqual>) => {
            compare(given[0].byteLength);

            return original.timingSafeEqual(...given);
        },
    };
});

const NOW = 1_760_000_000_000;
const TIMESTAMP = String(NOW);
const CURRENT = "the-current-secret";
const PREVIOUS = "the-previous-secret";

describe("the comparison of the signatures", () => {
    beforeEach(() => {
        compare.mockClear();
    });

    it("compares the body's signature in constant time against every secret, the matching one first or not", () => {
        const body = Buffer.from("{}");
        const request = { body, signature: signBody(CURRENT, TIMESTAMP, body), timestamp: TIMESTAMP };

        expect(isSignedRequest([CURRENT, PREVIOUS], request, NOW)).toBe(true);
        expect(compare).toHaveBeenCalledTimes(2);

        compare.mockClear();

        expect(isSignedRequest([PREVIOUS, CURRENT], request, NOW)).toBe(true);
        expect(compare).toHaveBeenCalledTimes(2);
    });

    it("compares the declared length's signature in constant time against every secret, 32 bytes with 32 bytes", () => {
        const request = { length: 4096, signature: signLength(CURRENT, TIMESTAMP, 4096), timestamp: TIMESTAMP };

        expect(isSignedLength([CURRENT, PREVIOUS], request, NOW)).toBe(true);
        expect(compare.mock.calls).toStrictEqual([[32], [32]]);

        compare.mockClear();

        expect(isSignedLength([PREVIOUS, CURRENT], request, NOW)).toBe(true);
        expect(compare).toHaveBeenCalledTimes(2);
        compare.mockClear();
        // A signature that is not the format is refused before any comparison, which would throw on a length that differs.
        expect(isSignedLength([CURRENT], { ...request, signature: "v1l=abcd" }, NOW)).toBe(false);
        expect(compare).not.toHaveBeenCalled();
    });
});
