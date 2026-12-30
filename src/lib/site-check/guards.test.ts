import { describe, expect, it } from "vitest";

import { isRecord } from "@/lib/site-check/guards";

describe(isRecord, () => {
    it("takes an object and nothing else", () => {
        expect(isRecord({})).toBe(true);
        expect(isRecord({ a: 1 })).toBe(true);
        expect(isRecord([])).toBe(false);
        expect(isRecord([{ a: 1 }])).toBe(false);
        expect(isRecord(null)).toBe(false);
        expect(isRecord(undefined)).toBe(false);
        expect(isRecord("text")).toBe(false);
        expect(isRecord(1)).toBe(false);
    });
});
