import { describe, expect, it } from "vitest";

import { baselineEntryOf, consentGapsOf, hasNoConsentResult, lostConsentChecks } from "../../scripts/canary-lost-checks";

const gap = (ruleId: string, reasonCode?: string) => {
    return { group: "consent", id: ruleId, reason: "", ...(reasonCode === undefined ? {} : { reasonCode }), ruleId, title: ruleId };
};

describe("lostConsentChecks", () => {
    const findings = ["consent-gpc-signal|`Sec-GPC`", "consent-third-party-before-click", "seo-title-missing|https://example.test/"];

    describe("against a baseline that holds findings only", () => {
        it("names a consent check with a finding in the baseline that did not run, whatever the reason", () => {
            expect(lostConsentChecks({ findings }, [gap("consent-gpc-signal", "deadline"), gap("consent-third-party-before-click", "banner-not-recognised")])).toStrictEqual([
                { reason: "deadline", ruleId: "consent-gpc-signal" },
                { reason: "banner-not-recognised", ruleId: "consent-third-party-before-click" },
            ]);
        });

        it("says so when the gap has no reason code", () => {
            expect(lostConsentChecks({ findings }, [gap("consent-gpc-signal")])).toStrictEqual([{ reason: "no reason code", ruleId: "consent-gpc-signal" }]);
        });

        it("ignores a consent check with no finding in the baseline and a check of another group", () => {
            expect(lostConsentChecks({ findings }, [gap("consent-asked-again-after-reject", "timeout"), gap("seo-title-missing", "timeout")])).toStrictEqual([]);
        });

        it("does not take a rule whose id only begins like another rule's for that rule", () => {
            expect(lostConsentChecks({ findings: ["consent-gpc-signal-extra|`x`"] }, [gap("consent-gpc-signal", "timeout")])).toStrictEqual([]);
        });
    });

    describe("against a baseline that recorded its gaps", () => {
        const baseline = { findings, notTested: ["consent-asked-again-after-reject"] };

        it("names a consent check that passed in the baseline and does not run now", () => {
            expect(lostConsentChecks(baseline, [gap("consent-choice-changes-nothing", "timeout")])).toStrictEqual([{ reason: "timeout", ruleId: "consent-choice-changes-nothing" }]);
        });

        it("lets a consent check that did not run in the baseline either", () => {
            expect(lostConsentChecks(baseline, [gap("consent-asked-again-after-reject", "banner-wait-skipped"), gap("seo-title-missing", "timeout")])).toStrictEqual([]);
        });
    });

    describe("for a site with no entry in the baseline", () => {
        // The canary reads such a site as an entry that holds no finding and no gap: the entry it picks for an origin the baseline does not list.
        const none = baselineEntryOf({ "https://other.example": { findings: ["seo-title-missing|https://other.example/"], notTested: [] } }, "https://example.test");

        it("names every consent gap, whatever the reason, because none is on record", () => {
            expect(lostConsentChecks(none, [gap("consent-gpc-signal", "timeout"), gap("consent-reject-first-layer", "deadline"), gap("seo-title-missing", "timeout")])).toStrictEqual([
                { reason: "timeout", ruleId: "consent-gpc-signal" },
                { reason: "deadline", ruleId: "consent-reject-first-layer" },
            ]);
        });
    });

    it("picks the entry of the origin, and an empty one for an origin the baseline does not list", () => {
        const entry = { findings, notTested: ["consent-gpc-signal"] };

        expect(baselineEntryOf({ "https://example.test": entry }, "https://example.test")).toBe(entry);
        expect(baselineEntryOf({ "https://example.test": entry }, "https://new.example")).toStrictEqual({ findings: [], notTested: [] });
        expect(baselineEntryOf({}, "https://new.example")).toStrictEqual({ findings: [], notTested: [] });
    });

    it("lists the consent gaps once each, in order, for the baseline", () => {
        expect(consentGapsOf([gap("consent-gpc-signal"), gap("seo-title-missing"), gap("consent-choice-changes-nothing"), gap("consent-gpc-signal")])).toStrictEqual([
            "consent-choice-changes-nothing",
            "consent-gpc-signal",
        ]);
    });
});

describe("hasNoConsentResult", () => {
    const finding = (ruleId: string) => {
        return { group: ruleId.split("-")[0] ?? "", id: ruleId, observation: "", ruleId, severity: "ok", state: "owner-question", title: ruleId };
    };

    it("is true for the report of an address that led to another website: one row, and no consent rule in it", () => {
        expect(hasNoConsentResult({ findings: [], notTested: [gap("technical-site-elsewhere", "other-site")] })).toBe(true);
    });

    it("is true for a report with findings of other groups only", () => {
        expect(hasNoConsentResult({ findings: [finding("seo-title-missing")], notTested: [] })).toBe(true);
    });

    it("is false when a consent check gave a finding, ok or not", () => {
        expect(hasNoConsentResult({ findings: [finding("consent-button-values")], notTested: [] })).toBe(false);
    });

    it("is false when a consent check says it was not tested, whatever the reason: lostConsentChecks names those", () => {
        expect(hasNoConsentResult({ findings: [], notTested: [gap("consent-gpc-signal", "timeout")] })).toBe(false);
    });
});
