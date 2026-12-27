import { hkdfSync } from "node:crypto";

import { describe, expect, it, vi } from "vitest";
import * as z from "zod";

import { defineTicket, deriveKey, isSecretUsable, MAX_AGE_MS, MAX_TICKET_CHARS } from "@/lib/site-check/ticket";

const SECRET = "test-secret-with-more-than-thirty-two-characters";
const ORIGIN = "https://example.test";
const NOW = 1_800_000_000_000;

interface Filler {
    filler: string;
}

const fillerShapeSchema = z.looseObject({ filler: z.string().trim() });
const keepWhole = (value: Filler): Filler => value;
const test = defineTicket<Filler>({ cut: keepWhole, kind: "test", shape: fillerShapeSchema });
const other = defineTicket<Filler>({ cut: keepWhole, kind: "other", shape: fillerShapeSchema });

const sealed = (filler = "a"): string => test.seal(SECRET, ORIGIN, { filler }, NOW) ?? "";
const open = (ticket: string, overrides: { now?: number; origin?: string } = {}) => test.open(SECRET, ticket, { now: NOW, origin: ORIGIN, ...overrides });

describe("the ticket envelope", () => {
    it("opens what was sealed, for the same site", () => {
        expect(open(sealed("hello"), { now: NOW + 1000 })).toStrictEqual({ filler: "hello" });
    });

    it("seals nothing that opening would refuse for its size, however small it compresses", () => {
        expect(test.seal(SECRET, ORIGIN, { filler: "a".repeat(9 * 1024 * 1024) }, NOW)).toBeUndefined();
        expect(open(sealed("a".repeat(1024 * 1024)))?.filler).toHaveLength(1024 * 1024);
    });

    it("never opens a ticket sealed with a secret that is too short to count, an empty one included", () => {
        for (const weak of ["", "x".repeat(31)]) {
            const ticket = test.seal(weak, ORIGIN, { filler: "a" }, NOW) ?? "";

            expect(test.open(weak, ticket, { now: NOW + 1000, origin: ORIGIN })).toBeUndefined();
        }

        expect(test.open(undefined, sealed(), { now: NOW, origin: ORIGIN })).toBeUndefined();
    });

    it("refuses a ticket made with another secret, an altered one and one that is cut short", () => {
        const ticket = sealed();
        const middle = Math.floor(ticket.length / 2);
        const altered = `${ticket.slice(0, middle)}${ticket[middle] === "A" ? "B" : "A"}${ticket.slice(middle + 1)}`;

        expect(test.open("another-secret-with-more-than-thirty-two", ticket, { now: NOW, origin: ORIGIN })).toBeUndefined();
        expect(open(altered)).toBeUndefined();
        expect(open(ticket.slice(0, -4))).toBeUndefined();
        expect(open("")).toBeUndefined();
        expect(open("a".repeat(MAX_TICKET_CHARS + 1))).toBeUndefined();
    });

    it("never opens a ticket of another kind, for another site or from another time", () => {
        const ticket = sealed();

        expect(open(ticket)?.filler).toBe("a");
        expect(other.open(SECRET, ticket, { now: NOW, origin: ORIGIN })).toBeUndefined();
        expect(test.open(SECRET, other.seal(SECRET, ORIGIN, { filler: "a" }, NOW) ?? "", { now: NOW, origin: ORIGIN })).toBeUndefined();
        expect(open(ticket, { origin: "https://other.test" })).toBeUndefined();
        expect(open(ticket, { now: NOW + MAX_AGE_MS + 1 })).toBeUndefined();
        expect(open(ticket, { now: NOW + MAX_AGE_MS })).toBeDefined();
        expect(open(ticket, { now: NOW - 10 * 60_000 })).toBeUndefined();
    });

    it("refuses a ticket whose body does not have the shape of its kind", () => {
        const wrongShape = defineTicket<Filler>({ cut: keepWhole, kind: "test", shape: z.looseObject({ filler: z.number() }) });

        expect(wrongShape.open(SECRET, sealed(), { now: NOW, origin: ORIGIN })).toBeUndefined();
    });

    it("hides what the browser saw and the site from the visitor who carries the ticket", () => {
        const ticket = sealed("a-secret-marker-in-the-body");
        const raw = Buffer.from(ticket, "base64url").toString("latin1");

        expect(ticket).not.toContain("example");
        expect(raw).not.toContain("a-secret-marker-in-the-body");
        expect(raw).not.toContain("example.test");
    });

    it("seals the first cut that fits, makes the tight one only when needed, and gives nothing when none fits", () => {
        const huge = "a".repeat(9 * 1024 * 1024);
        const cut = vi.fn((value: Filler, isTight: boolean): Filler => (isTight ? { filler: "aaaaa" } : value));
        const cutting = defineTicket<Filler>({ cut, kind: "test", shape: fillerShapeSchema });

        expect(cutting.seal(SECRET, ORIGIN, { filler: "a" }, NOW)).toBeDefined();
        expect(cut.mock.calls.map(([, isTight]) => isTight)).toStrictEqual([false]);

        cut.mockClear();

        const ticket = cutting.seal(SECRET, ORIGIN, { filler: huge }, NOW) ?? "";

        expect(cut.mock.calls.map(([, isTight]) => isTight)).toStrictEqual([false, true]);
        expect(cutting.open(SECRET, ticket, { now: NOW, origin: ORIGIN })?.filler).toBe("aaaaa");
        expect(test.seal(SECRET, ORIGIN, { filler: huge }, NOW)).toBeUndefined();
    });

    it("accepts only a secret of at least 32 characters", () => {
        expect(isSecretUsable(undefined)).toBe(false);
        expect(isSecretUsable("short")).toBe(false);
        expect(isSecretUsable(SECRET)).toBe(true);
    });
});

describe("the keys derived from the secret", () => {
    it.each(["site-check-ticket", "site-check-visitor"])("gives the same bytes as the derivation that sealed tickets before, for %s", (purpose) => {
        expect(deriveKey(SECRET, purpose).equals(Buffer.from(hkdfSync("sha256", SECRET, "", purpose, 32)))).toBe(true);
    });

    it("gives one key per purpose and per secret", () => {
        expect(deriveKey(SECRET, "site-check-ticket").equals(deriveKey(SECRET, "site-check-visitor"))).toBe(false);
        expect(deriveKey(SECRET, "site-check-ticket").equals(deriveKey(`${SECRET}x`, "site-check-ticket"))).toBe(false);
    });
});
