import { randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import { openAccessibilityTicket, sealAccessibilityTicket } from "@/lib/site-check/a11y/ticket";
import { openTicket, sealTicket } from "@/lib/site-check/capture/ticket";
import { ORIGIN, pass, result, scan, scanned } from "@/lib/site-check/rules/a11y/fixture";
import { captured, makeSnapshot } from "@/lib/site-check/snapshot-fixture";
import { MAX_TICKET_CHARS } from "@/lib/site-check/ticket";

const SECRET = "test-secret-with-more-than-thirty-two-characters";
const NOW = 1_800_000_000_000;

const withViolation = scan([scanned("/", "start", { baseline: pass({ violations: [result("image-alt", "critical")] }) })]);

const open = (ticket: string) => openAccessibilityTicket(SECRET, ticket, { now: NOW, origin: ORIGIN });

/** A rule with `count` elements of random, incompressible text, so the size of a ticket does not depend on how well it compresses. */
const heavyRules = (count: number) =>
    Array.from({ length: count }, (_, index) => {
        return {
            id: `rule-${String(index)}`,
            impact: "serious" as const,
            nodeCount: 10,
            nodes: Array.from({ length: 10 }, () => {
                return { selector: randomBytes(120).toString("base64url"), snippet: randomBytes(120).toString("base64url") };
            }),
        };
    });

describe("accessibility tickets", () => {
    it("opens what was sealed, for the same site", () => {
        const ticket = sealAccessibilityTicket(SECRET, ORIGIN, withViolation, NOW) ?? "";

        // A key that is undefined is not in the JSON, so the two are compared as JSON.
        expect(JSON.stringify(open(ticket))).toBe(JSON.stringify(withViolation));
    });

    it("carries the parts of the statement and why a missing one proves nothing, through the loose `information`", () => {
        const withParts = scan([scanned("/")], {
            information: {
                authorityNamed: true,
                kind: "own-page",
                linkable: 1,
                linkedFrom: 1,
                parts: { barriers: false, enforcement: true, feedback: false, requirements: true },
                partsGap: "statement-as-document",
                truncated: false,
                url: `${ORIGIN}/barrierefreiheit`,
            },
        });
        const opened = open(sealAccessibilityTicket(SECRET, ORIGIN, withParts, NOW) ?? "");

        expect(opened?.information).toStrictEqual(withParts.information);
    });

    it("never carries a picture, and keeps what else the elements hold when it takes the picture out", () => {
        const shot = { base64: "AAAA", height: 40, mime: "image/jpeg" as const, width: 40 };
        const nodes = Array.from({ length: 5 }, (_value, index) => {
            return { selector: `img.n${String(index)}`, shot, snippet: `<img class="${"x".repeat(150)}">` };
        });
        const pictured = scan([scanned("/", "start", { baseline: pass({ violations: [{ id: "image-alt", impact: "critical", nodeCount: 5, nodes }] }) })]);
        const opened = open(sealAccessibilityTicket(SECRET, ORIGIN, pictured, NOW) ?? "");
        const kept = opened?.pages[0]?.baseline.violations[0]?.nodes;

        // Five elements with their whole snippets: more than the tight cut would leave, so this is the normal cut.
        expect(kept?.map((node) => node.selector)).toStrictEqual(nodes.map((node) => node.selector));
        expect(kept?.every((node) => node.snippet.length > 100)).toBe(true);
        expect(JSON.stringify(kept)).not.toContain("shot");
    });

    it("never opens as a consent ticket, nor a consent ticket as this one", () => {
        const consent =
            sealTicket(SECRET, ORIGIN, { banner: { isRecognised: false }, capture: captured("none", [makeSnapshot({ phase: "first-load" })]) }, NOW) ?? "";
        const accessibility = sealAccessibilityTicket(SECRET, ORIGIN, withViolation, NOW) ?? "";

        expect(consent).not.toBe("");
        expect(open(consent)).toBeUndefined();
        expect(openTicket(SECRET, accessibility, { now: NOW, origin: ORIGIN, state: "none" })).toBeUndefined();
    });

    it("cuts a large scan down to fit and gives no ticket for one that still does not fit", () => {
        const page = (violations: ReturnType<typeof heavyRules>) => scanned("/", "start", { baseline: pass({ violations }) });
        const large = scan([page(heavyRules(150))]);
        const huge = scan(Array.from({ length: 10 }, () => page(heavyRules(150))));
        const ticket = sealAccessibilityTicket(SECRET, ORIGIN, large, NOW);

        expect(ticket).toBeDefined();
        expect(ticket?.length).toBeLessThanOrEqual(MAX_TICKET_CHARS);
        expect(open(ticket ?? "")?.pages[0]?.baseline.violations[0]?.nodes).toHaveLength(3);
        expect(open(ticket ?? "")?.pages[0]?.baseline.violations[0]?.nodeCount).toBe(10);
        expect(sealAccessibilityTicket(SECRET, ORIGIN, huge, NOW)).toBeUndefined();
    });

    it("keeps a page that was not scanned, with its reason", () => {
        const failed = scan([scanned("/"), { ...scanned("/impressum", "legal"), reason: "timeout", state: "not-scanned" }]);
        const opened = open(sealAccessibilityTicket(SECRET, ORIGIN, failed, NOW) ?? "");

        expect(opened?.pages.map((entry) => [entry.state, entry.reason])).toStrictEqual([
            ["scanned", undefined],
            ["not-scanned", "timeout"],
        ]);
    });

    describe("with the browser probes", () => {
        /** Five full lists of random selectors, as long as a selector may be, so nothing compresses. */
        const nodes = () => {
            return { count: 40, selectors: Array.from({ length: 5 }, () => randomBytes(150).toString("base64url")) };
        };
        const probes = (): NonNullable<ReturnType<typeof scanned>["probes"]> => {
            return {
                focus: { hidden: nodes(), jumps: nodes(), notVisible: nodes(), presses: 60, state: "done", trap: randomBytes(150).toString("base64url") },
                reflow: { elements: nodes(), overflows: true, state: "done" },
                spacing: { clipped: nodes(), state: "done" },
            };
        };
        const probedPages = (count: number, violations: ReturnType<typeof heavyRules> = []) =>
            Array.from({ length: count }, (_, index) => scanned(`/seite-${String(index)}`, "layout", { baseline: pass({ violations }), probes: probes() }));

        it("holds all four probes on five pages, next to what axe found, well inside the limit", () => {
            const withoutProbes = scan(
                probedPages(5, heavyRules(30)).map((entry) => {
                    return { ...entry, probes: undefined };
                }),
            );
            const full = scan(probedPages(5, heavyRules(30)));
            const plain = sealAccessibilityTicket(SECRET, ORIGIN, withoutProbes, NOW) ?? "";
            const ticket = sealAccessibilityTicket(SECRET, ORIGIN, full, NOW) ?? "";

            expect(ticket).not.toBe("");
            expect(ticket.length).toBeLessThanOrEqual(MAX_TICKET_CHARS);
            // The probes alone, as random text that cannot be compressed, stay a small part of what the limit allows.
            expect(ticket.length - plain.length).toBeLessThan(MAX_TICKET_CHARS / 10);
            expect(JSON.stringify(open(ticket))).toBe(JSON.stringify(full));
        });

        it("cuts the probes' selectors, not their counts or results, when the scan is too large as it is", () => {
            // Three pages of random axe results do not fit as they are (they need the tight cut), and fit after it.
            const large = scan(probedPages(3, heavyRules(150)));
            const ticket = sealAccessibilityTicket(SECRET, ORIGIN, large, NOW);
            const first = open(ticket ?? "")?.pages[0]?.probes;

            expect(ticket).toBeDefined();
            expect(open(ticket ?? "")?.pages[0]?.baseline.violations[0]?.nodes).toHaveLength(3);
            expect(first?.focus).toMatchObject({ presses: 60, state: "done" });
            expect(first?.reflow).toMatchObject({ overflows: true, state: "done" });
            expect(first?.spacing.state === "done" && first.spacing.clipped.count).toBe(40);
            expect(first?.spacing.state === "done" && first.spacing.clipped.selectors).toHaveLength(2);
            expect(first?.focus.state === "done" && first.focus.trap?.length).toBeLessThanOrEqual(100);
        });
    });
});
