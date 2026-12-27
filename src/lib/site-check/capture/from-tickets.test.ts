import { describe, expect, it, vi } from "vitest";

import consentCaptureFromTickets from "@/lib/site-check/capture/from-tickets";
import { sealTicket } from "@/lib/site-check/capture/ticket";
import { startPageHosts } from "@/lib/site-check/rules/consent/shared";
import { captured, makeSnapshot, ORIGIN } from "@/lib/site-check/snapshot-fixture";

// The request that judges tickets must not load the module that opens a browser: if anything on this path imports it, the file fails.
// eslint-disable-next-line no-restricted-syntax -- the mock is the assertion: it forbids a module instead of replacing one with a stand-in.
vi.mock(import("@/lib/site-check/capture/capture-state"), () => {
    throw new Error("the browser capture was loaded on the judging path");
});

const LANDED = `${ORIGIN}/`;
const SECRET = "test-secret-with-more-than-thirty-two-characters";

const ticketFor = (state: "accept" | "none", host?: string, url = `${ORIGIN}/`): string => {
    const requests =
        host === undefined
            ? []
            : [{ aborted: false, host, party: "third" as const, phase: "first-load" as const, resourceType: "script", url: `https://${host}/a.js` }];

    return (
        sealTicket(SECRET, ORIGIN, {
            banner: { isRecognised: true, tool: "test-banner" },
            capture: captured(state, [makeSnapshot({ requests, state, url })]),
        }) ?? ""
    );
};

describe("putting tickets together", () => {
    it("uses the states that have a valid ticket and reports the others as not tested", () => {
        const capture = consentCaptureFromTickets(SECRET, ORIGIN, { none: ticketFor("none") }, LANDED);

        expect(capture.states.none.status).toBe("captured");
        expect(capture.states.accept).toStrictEqual({ reason: "browser-unavailable", state: "accept", status: "not-tested" });
        expect(capture.banner.isRecognised).toBe(true);
    });

    it("gives a state without a ticket the reason the page named for it, and nothing else that same reason", () => {
        const capture = consentCaptureFromTickets(SECRET, ORIGIN, { none: ticketFor("none") }, LANDED, {
            accept: "busy",
            gpc: "too-large",
            reject: "rate-limited",
        });

        expect(capture.states.none.status).toBe("captured");
        expect(capture.states.accept).toStrictEqual({ reason: "busy", state: "accept", status: "not-tested" });
        expect(capture.states.gpc).toStrictEqual({ reason: "too-large", state: "gpc", status: "not-tested" });
        expect(capture.states.reject).toStrictEqual({ reason: "rate-limited", state: "reject", status: "not-tested" });
    });

    it("does not let a reason replace a ticket that was sent: one that does not open stays no browser", () => {
        const capture = consentCaptureFromTickets(SECRET, ORIGIN, { none: "not-a-ticket" }, LANDED, { none: "busy" });

        expect(capture.states.none).toStrictEqual({ reason: "browser-unavailable", state: "none", status: "not-tested" });
    });

    it("counts a ticket for the wrong state, the wrong site or a wrong secret as missing", () => {
        const swapped = consentCaptureFromTickets(SECRET, ORIGIN, { accept: ticketFor("none") }, LANDED);
        const otherSite = consentCaptureFromTickets(SECRET, "https://other.test", { none: ticketFor("none") }, LANDED);
        const otherSecret = consentCaptureFromTickets("another-secret-with-more-than-thirty-two", ORIGIN, { none: ticketFor("none") }, LANDED);

        expect(swapped.states.accept.status).toBe("not-tested");
        expect(otherSite.states.none.status).toBe("not-tested");
        expect(otherSecret.states.none.status).toBe("not-tested");
    });

    it("trusts no ticket when the server has no usable secret", () => {
        const capture = consentCaptureFromTickets(undefined, ORIGIN, { none: ticketFor("none") }, LANDED);

        expect(capture.states.none.status).toBe("not-tested");
        expect(capture.banner.isRecognised).toBe(false);
    });

    it("does not use a state whose browser landed on another site than the page loader", () => {
        const redirected = ticketFor("none", undefined, "https://attacker.test/");
        const capture = consentCaptureFromTickets(SECRET, ORIGIN, { none: redirected }, LANDED);

        expect(capture.states.none).toStrictEqual({ reason: "site-differs", state: "none", status: "not-tested" });
        expect(
            consentCaptureFromTickets(SECRET, ORIGIN, { none: ticketFor("none", undefined, "https://www.example.test/page") }, "https://example.test/").states
                .none.status,
        ).toBe("captured");
    });

    it("reads the hosts of the start page before any click, and none when that state is missing", () => {
        const withHost = consentCaptureFromTickets(SECRET, ORIGIN, { none: ticketFor("none", "cdn.vendor.test") }, LANDED);
        const without = consentCaptureFromTickets(SECRET, ORIGIN, {}, LANDED);

        expect(startPageHosts(withHost)).toStrictEqual(["cdn.vendor.test"]);
        expect(startPageHosts(without)).toBeUndefined();
    });
});
