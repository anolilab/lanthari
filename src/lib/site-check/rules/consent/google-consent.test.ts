import { describe, expect, it } from "vitest";

import { firstPartyRequest, googleRequest, request, scenario, withFailedState } from "@/lib/site-check/rules/consent/fixtures";
import googleConsentAfterReject from "@/lib/site-check/rules/consent/google-consent-after-reject";
import googleConsentModeBeforeChoice from "@/lib/site-check/rules/consent/google-consent-before-choice";
import googleConsentDeniedAfterReject from "@/lib/site-check/rules/consent/google-consent-denied-after-reject";
import { googleSignals } from "@/lib/site-check/rules/consent/google-signal";
import type { CapturedRequest, ConsentCapture } from "@/lib/site-check/snapshot";
import { runRules } from "@/lib/site-check/rules/run-rules";

/** The request lines are shaped like the ones a Google tag sends, with invented ids. */

const rules = [googleConsentAfterReject, googleConsentModeBeforeChoice, googleConsentDeniedAfterReject];

const afterReject = (...requests: CapturedRequest[]): ConsentCapture =>
    scenario([["reject", "after-click", { requests: [firstPartyRequest("after-click"), ...requests] }]]);
const beforeChoice = (...requests: CapturedRequest[]): ConsentCapture =>
    scenario([["none", "first-load", { requests: [firstPartyRequest("first-load"), ...requests] }]]);

const run = (capture: ConsentCapture) => runRules(rules, capture).map((finding) => [finding.ruleId, finding.state, finding.severity]);

describe("google Consent Mode rules", () => {
    it("reports high when a request after reject says storage is granted (G111), and names the host and the value", () => {
        const findings = runRules([googleConsentAfterReject], afterReject(googleRequest("G111", "after-click")));

        expect(findings).toMatchObject([
            {
                kind: "heuristic",
                needsLegalReview: true,
                severity: "high",
                state: "found",
                values: { count: 1, gcs: "G111", host: "region1.google-analytics.com" },
            },
        ]);
    });

    it("also reports a request that grants only analytics (G101) or only ad storage (G110), and one after the reload", () => {
        expect(run(afterReject(googleRequest("G101", "after-click")))).toStrictEqual([["consent-google-consent-after-reject", "found", "high"]]);
        expect(run(afterReject(googleRequest("G110", "after-click")))).toStrictEqual([["consent-google-consent-after-reject", "found", "high"]]);

        const reload = scenario([["reject", "after-reload", { requests: [firstPartyRequest("after-reload"), googleRequest("G111", "after-reload")] }]]);

        expect(run(reload)).toStrictEqual([["consent-google-consent-after-reject", "found", "high"]]);
    });

    it("reports ok when every request after reject says denied (G100)", () => {
        expect(run(afterReject(googleRequest("G100", "after-click"), googleRequest("G100", "after-click")))).toStrictEqual([
            ["consent-google-consent-denied-after-reject", "ok", "ok"],
        ]);
    });

    it("is not ok when one request after reject grants", () => {
        expect(run(afterReject(googleRequest("G100", "after-click"), googleRequest("G111", "after-click")))).toStrictEqual([
            ["consent-google-consent-after-reject", "found", "high"],
        ]);
    });

    it("judges a host by its last signal: a default sent just before the update is not the state the visitor was left in", () => {
        const stale = afterReject(googleRequest("G111", "after-click"), googleRequest("G100", "after-click"));

        expect(runRules([googleConsentAfterReject], stale)).toStrictEqual([]);

        const notKept = scenario([
            ["reject", "after-click", { requests: [firstPartyRequest("after-click"), googleRequest("G100", "after-click")] }],
            ["reject", "after-reload", { requests: [firstPartyRequest("after-reload"), googleRequest("G111", "after-reload")] }],
        ]);

        expect(runRules([googleConsentAfterReject], notKept)).toMatchObject([{ state: "found", values: { count: 1, gcs: "G111" } }]);
    });

    it("asks the owner about a denied signal before any choice, without a verdict", () => {
        const findings = runRules(rules, beforeChoice(googleRequest("G100", "first-load")));

        expect(findings).toMatchObject([
            {
                kind: "owner-question",
                needsLegalReview: true,
                ruleId: "consent-google-consent-mode-before-choice",
                severity: "medium",
                state: "owner-question",
                values: { gcs: "G100" },
            },
        ]);
    });

    it("stays silent before any choice for a granted signal and without Google requests", () => {
        expect(run(beforeChoice(googleRequest("G111", "first-load")))).toStrictEqual([]);
        expect(run(scenario())).toStrictEqual([]);
    });

    it("ignores what is not a readable signal on a Google measurement host", () => {
        const withGcs = (host: string, path: string, gcs: string, overrides: Partial<CapturedRequest> = {}) =>
            request(host, { phase: "after-click", url: `https://${host}${path}?gcs=${gcs}`, ...overrides });

        expect(
            run(
                afterReject(
                    withGcs("region1.google-analytics.com", "/g/collect", "G1--"),
                    withGcs("region1.google-analytics.com", "/g/collect", "G211"),
                    withGcs("region1.google-analytics.com", "/g/collect", "G111", { aborted: true }),
                    withGcs("www.google.com", "/search", "G111"),
                    withGcs("shop.example.test", "/collect", "G111", { party: "first" }),
                    withGcs("cdn.vendor-example.test", "/collect", "G111"),
                ),
            ),
        ).toStrictEqual([]);
    });

    it("reads Google Ads and Tag Manager hosts and the measurement paths of google.com", () => {
        const signal = (host: string, path: string) =>
            googleSignals([request(host, { phase: "after-click", url: `https://${host}${path}?gcs=G111` })]).map((entry) => entry.host);

        expect(signal("www.googletagmanager.com", "/gtag/js")).toStrictEqual(["www.googletagmanager.com"]);
        expect(signal("googleads.g.doubleclick.net", "/pagead/viewthroughconversion/1/")).toStrictEqual(["googleads.g.doubleclick.net"]);
        expect(signal("analytics.google.com", "/g/collect")).toStrictEqual(["analytics.google.com"]);
        expect(signal("www.google.com", "/ccm/collect")).toStrictEqual(["www.google.com"]);
        expect(signal("www.google.com", "/pagead/1p-user-list/1")).toStrictEqual(["www.google.com"]);
    });

    it("keeps nothing of the query but the value of gcs", () => {
        const findings = runRules(rules, afterReject(googleRequest("G111", "after-click")));
        const text = JSON.stringify(findings);

        for (const secret of ["G-TEST000000", "1234567890.1760000000", "1760000000000", "1920x1080", "de-de"]) {
            expect(text).not.toContain(secret);
        }
    });

    it("says not tested when the reject state could not be captured, for the rule that reads it", () => {
        const findings = runRules([googleConsentAfterReject], withFailedState("reject", "button-missing"));

        expect(findings).toMatchObject([{ state: "not-tested", values: { reason: "button-missing" } }]);
        expect(run(withFailedState("reject", "button-missing")).filter(([, state]) => state !== "not-tested")).toStrictEqual([]);
    });
});
