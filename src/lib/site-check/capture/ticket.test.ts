import { randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import type { StateResult } from "@/lib/site-check/capture/state-result";
import { openTicket, sealTicket } from "@/lib/site-check/capture/ticket";
import { acceptButton } from "@/lib/site-check/rules/consent/fixtures";
import servicesVsHosts from "@/lib/site-check/rules/consent/services-vs-hosts";
import { captured, makeCapture, makeSnapshot, ORIGIN } from "@/lib/site-check/snapshot-fixture";
import { MAX_TICKET_CHARS } from "@/lib/site-check/ticket";

const SECRET = "test-secret-with-more-than-thirty-two-characters";
const NOW = 1_800_000_000_000;
const BIG_HTML = "<p>text</p>".repeat(100_000);

const result = (state: "accept" | "none" = "none", html = "<p>page</p>") => {
    return {
        banner: { isRecognised: true, tool: "test-banner" },
        capture: captured(state, [makeSnapshot({ html, phase: "first-load" }), makeSnapshot({ html, phase: "after-reload" })]),
    };
};

const roundTrip = (value: StateResult, state: "accept" | "none" = "none"): StateResult | undefined =>
    openTicket(SECRET, sealTicket(SECRET, ORIGIN, value, NOW) ?? "", { now: NOW, origin: ORIGIN, state });

const htmlOf = (state: StateResult | undefined) => (state?.capture.status === "captured" ? state.capture.snapshots.map((snapshot) => snapshot.html) : []);

describe("capture tickets", () => {
    it("opens what was sealed, for the same site and state", () => {
        const opened = roundTrip(result());

        expect(opened?.banner).toStrictEqual({ isRecognised: true, tool: "test-banner" });
        expect(opened?.capture.status).toBe("captured");
    });

    it("refuses a ticket for another state than the one it carries", () => {
        const ticket = sealTicket(SECRET, ORIGIN, result("none"), NOW) ?? "";

        expect(openTicket(SECRET, ticket, { now: NOW, origin: ORIGIN, state: "accept" })).toBeUndefined();
        expect(openTicket(undefined, ticket, { now: NOW, origin: ORIGIN, state: "none" })).toBeUndefined();
    });

    it("gives no ticket for a capture that does not fit, and cuts a large one down to fit", () => {
        const noise = (count: number) =>
            Array.from({ length: count }, (_, index) => {
                return {
                    aborted: false,
                    host: "example.test",
                    party: "first" as const,
                    phase: "first-load" as const,
                    resourceType: "xhr",
                    url: `https://example.test/${Buffer.from(String(Math.sin(index + 1)).repeat(120)).toString("base64url")}`,
                };
            });
        const many = { banner: { isRecognised: true }, capture: captured("none", [makeSnapshot({ requests: noise(2500), state: "none" })]) };
        const cookies = Array.from({ length: 20_000 }, (_, index) => {
            return {
                belongsToConsentTool: false,
                domain: "example.test",
                httpOnly: false,
                name: `c${String(index)}`,
                party: "first" as const,
                phase: "first-load" as const,
                secure: true,
                value: randomBytes(150).toString("base64url"),
            };
        });
        const huge = { banner: { isRecognised: true }, capture: captured("none", [makeSnapshot({ cookies, state: "none" })]) };

        expect(sealTicket(SECRET, ORIGIN, many, NOW)).toBeDefined();
        expect(sealTicket(SECRET, ORIGIN, huge, NOW)).toBeUndefined();
    });

    it("keeps the whole page source of the first load without a click, and drops it everywhere else", () => {
        expect(htmlOf(roundTrip(result("none", BIG_HTML)))).toStrictEqual([BIG_HTML, ""]);
        expect(htmlOf(roundTrip(result("accept", BIG_HTML), "accept"))).toStrictEqual(["", ""]);
    });

    it("stays far below the size limit for a page of 2 MB", () => {
        const ticket = sealTicket(SECRET, ORIGIN, result("none", "x".repeat(2 * 1024 * 1024)), NOW) ?? "";

        expect(ticket.length).toBeLessThan(MAX_TICKET_CHARS / 4);
    });

    it("keeps a state that was not captured as it is", () => {
        const ticket =
            sealTicket(SECRET, ORIGIN, { banner: { isRecognised: false }, capture: { reason: "timeout", state: "none", status: "not-tested" } }, NOW) ?? "";

        expect(openTicket(SECRET, ticket, { now: NOW, origin: ORIGIN, state: "none" })?.capture).toStrictEqual({
            reason: "timeout",
            state: "none",
            status: "not-tested",
        });
    });
});

describe("the page source in a ticket, as the rule that reads it sees it", () => {
    const host = "cdn.vendor.test";
    const request = { aborted: false, host, party: "third" as const, phase: "first-load" as const, resourceType: "script", url: `https://${host}/a.js` };
    const withSource = (html: string): StateResult => {
        return {
            banner: { isRecognised: true, tool: "test-banner" },
            capture: captured("none", [makeSnapshot({ buttons: [acceptButton()], html, requests: [request], state: "none" })]),
        };
    };
    const findingsOf = (value: StateResult | undefined) =>
        servicesVsHosts.evaluate(makeCapture({ states: { ...makeCapture().states, none: value?.capture ?? captured("none", []) } }));
    /** Random text inside a script: it does not compress, so the whole source cannot be sealed, and the rule ignores it. */
    const heavyScript = `<script>${randomBytes(400_000).toString("base64url")}</script>`;

    it("finds a provider name that stands after the first 150 000 characters of the page, as in the page itself", () => {
        const page = withSource(`<main>${"<p>text</p>".repeat(20_000)}</main><footer>Analytics by Vendor</footer>`);
        const opened = roundTrip(page);

        expect(htmlOf(opened)[0]).toBe(htmlOf(page)[0]);
        expect(findingsOf(page)).toStrictEqual([]);
        expect(findingsOf(opened)).toStrictEqual([]);
    });

    it("gives the rule the same result when the source has to be reduced to its text to fit", () => {
        const page = withSource(`${heavyScript}<main><p>Analytics by <b>Vendor</b></p></main><style>.vendor-not-text { color: red }</style>`);
        const opened = roundTrip(page);

        expect(htmlOf(opened)[0]).not.toContain("<script");
        expect(htmlOf(opened)[0]).toContain("Vendor");
        expect(htmlOf(opened)[0]?.length).toBeLessThan(1000);
        expect(findingsOf(page)).toStrictEqual([]);
        expect(findingsOf(opened)).toStrictEqual([]);
    });

    it("still reports a provider whose name is nowhere in the text, whole or reduced", () => {
        const plain = withSource("<main><p>Nothing about analytics</p></main>");
        const reduced = withSource(`${heavyScript}<main><p>Nothing about analytics</p></main>`);

        expect(findingsOf(plain).map((finding) => finding.state)).toStrictEqual(["not-found-by-text-search"]);
        expect(findingsOf(roundTrip(plain))).toStrictEqual(findingsOf(plain));
        expect(htmlOf(roundTrip(reduced))[0]).not.toContain("<script");
        expect(findingsOf(roundTrip(reduced))).toStrictEqual(findingsOf(reduced));
    });

    it("does not read a name that stands only inside a script or a style as text of the page", () => {
        const page = withSource(`${heavyScript}<main>Hello</main>`.replace("</script>", " vendor</script>"));

        expect(findingsOf(page)).toHaveLength(1);
        expect(findingsOf(roundTrip(page))).toStrictEqual(findingsOf(page));
    });
});
