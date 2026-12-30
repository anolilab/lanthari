import { describe, expect, it } from "vitest";

import { hasAllowance, sealAllowance } from "@/lib/site-check/allowance";
import { MAX_AGE_MS } from "@/lib/site-check/ticket";

const SECRET = "test-secret-with-more-than-thirty-two-characters";
const SITE = "https://example.test";
const VISITOR = "aaaaaaaabbbbbbbb";
const OTHER_VISITOR = "bbbbbbbbaaaaaaaa";

describe("the allowance", () => {
    it("opens for the site and the visitor it was made for, as often as it is shown", () => {
        const allowance = sealAllowance(SECRET, SITE, VISITOR);

        expect(hasAllowance(SECRET, allowance, { origin: SITE, visitor: VISITOR })).toBe(true);
        expect(hasAllowance(SECRET, allowance, { origin: SITE, visitor: VISITOR })).toBe(true);
    });

    it("does not open for another site, another visitor, without a ticket, or with an unusable secret", () => {
        const allowance = sealAllowance(SECRET, SITE, VISITOR);

        expect(hasAllowance(SECRET, allowance, { origin: "https://other.test", visitor: VISITOR })).toBe(false);
        expect(hasAllowance(SECRET, allowance, { origin: SITE, visitor: OTHER_VISITOR })).toBe(false);
        expect(hasAllowance(SECRET, undefined, { origin: SITE, visitor: VISITOR })).toBe(false);
        expect(hasAllowance(SECRET, "", { origin: SITE, visitor: VISITOR })).toBe(false);
        expect(hasAllowance("short", allowance, { origin: SITE, visitor: VISITOR })).toBe(false);
        expect(hasAllowance(undefined, allowance, { origin: SITE, visitor: VISITOR })).toBe(false);
    });

    it("does not open when the visitor name it holds, or the one it is shown to, is empty or is not the name of a visitor", () => {
        expect(hasAllowance(SECRET, sealAllowance(SECRET, SITE, ""), { origin: SITE, visitor: "" })).toBe(false);
        expect(hasAllowance(SECRET, sealAllowance(SECRET, SITE, "203.0.113.7"), { origin: SITE, visitor: "203.0.113.7" })).toBe(false);
        expect(hasAllowance(SECRET, sealAllowance(SECRET, SITE, VISITOR), { origin: SITE, visitor: "" })).toBe(false);
    });

    it("lasts fifteen minutes and not longer", () => {
        const issuedAt = 1_000_000_000_000;
        const allowance = sealAllowance(SECRET, SITE, VISITOR, issuedAt);

        expect(MAX_AGE_MS).toBe(15 * 60 * 1000);
        expect(hasAllowance(SECRET, allowance, { now: issuedAt + MAX_AGE_MS, origin: SITE, visitor: VISITOR })).toBe(true);
        expect(hasAllowance(SECRET, allowance, { now: issuedAt + MAX_AGE_MS + 1, origin: SITE, visitor: VISITOR })).toBe(false);
    });
});
