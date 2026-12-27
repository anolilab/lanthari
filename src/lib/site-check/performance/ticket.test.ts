import { randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import { missingAccessibilityScan } from "@/lib/site-check/a11y/page";
import { openAccessibilityTicket, sealAccessibilityTicket } from "@/lib/site-check/a11y/ticket";
import { openPerformanceTicket, sealPerformanceTicket } from "@/lib/site-check/performance/ticket";
import type { PerformanceScan } from "@/lib/site-check/performance/types";
import { measured, ORIGIN, scanOf } from "@/lib/site-check/rules/performance/fixtures";
import { MAX_TICKET_CHARS } from "@/lib/site-check/ticket";

const SECRET = "test-secret-with-more-than-thirty-two-characters";
const NOW = 1_800_000_000_000;

const sample = scanOf(measured({ lcp: 3100, lcpElement: "img (a.jpg)" }), { reason: "timeout", role: "pinned", state: "not-measured", url: `${ORIGIN}/slow` });

const open = (ticket: string, origin = ORIGIN) => openPerformanceTicket(SECRET, ticket, { now: NOW, origin });

describe("page speed tickets", () => {
    it("opens what was sealed, for the same site, and keeps a page that was not measured with its reason", () => {
        const ticket = sealPerformanceTicket(SECRET, ORIGIN, sample, NOW) ?? "";

        // A key that is undefined is not in the JSON, so the two are compared as JSON.
        expect(JSON.stringify(open(ticket))).toBe(JSON.stringify(sample));
        expect(open(ticket)?.pages.map((page) => page.state)).toStrictEqual(["measured", "not-measured"]);
    });

    it("does not open for another site, after 15 minutes or with another secret", () => {
        const ticket = sealPerformanceTicket(SECRET, ORIGIN, sample, NOW) ?? "";

        expect(open(ticket, "https://other.test")).toBeUndefined();
        expect(openPerformanceTicket(SECRET, ticket, { now: NOW + 16 * 60 * 1000, origin: ORIGIN })).toBeUndefined();
        expect(openPerformanceTicket("another-secret-with-more-than-thirty-two-chars", ticket, { now: NOW, origin: ORIGIN })).toBeUndefined();
    });

    it("never opens as an accessibility ticket, nor an accessibility ticket as this one", () => {
        const accessibility = sealAccessibilityTicket(SECRET, ORIGIN, missingAccessibilityScan("browser-unavailable"), NOW) ?? "";
        const performance = sealPerformanceTicket(SECRET, ORIGIN, sample, NOW) ?? "";

        expect(accessibility).not.toBe("");
        expect(open(accessibility)).toBeUndefined();
        expect(openAccessibilityTicket(SECRET, performance, { now: NOW, origin: ORIGIN })).toBeUndefined();
    });

    it("gives no ticket for a measurement that does not fit, and a ticket of five pages fits", () => {
        const page = (index: number) => measured({}, `/${String(index)}`, "pinned");
        const five: PerformanceScan = scanOf(...Array.from({ length: 5 }, (_, index) => page(index)));
        const huge: PerformanceScan = scanOf(
            ...Array.from({ length: 4000 }, (_, index) => {
                return { ...page(index), url: `${ORIGIN}/${randomBytes(150).toString("base64url")}${String(index)}` };
            }),
        );

        expect(sealPerformanceTicket(SECRET, ORIGIN, five, NOW)?.length).toBeLessThanOrEqual(MAX_TICKET_CHARS);
        expect(sealPerformanceTicket(SECRET, ORIGIN, huge, NOW)).toBeUndefined();
    });
});
