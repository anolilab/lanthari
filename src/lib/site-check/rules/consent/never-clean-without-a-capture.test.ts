import { describe, expect, it } from "vitest";

import consentRules from "@/lib/site-check/rules/consent/registry";
import type { ConsentCapture, ConsentState, PageSnapshot, StateCapture } from "@/lib/site-check/snapshot";
import { CONSENT_STATES } from "@/lib/site-check/snapshot";
import { captured, makeCapture, makeSnapshot } from "@/lib/site-check/snapshot-fixture";

/**
 * Rules whose empty answer is "nothing to report", not "checked and clean": they note what the capture saw (a frame it did not
 * load, a Google signal that denied storage) and add nothing when there was nothing to see. A rule that reads as a pass has to say
 * "not tested" when the capture holds nothing to judge, so this list is short and each entry says why.
 */
const OBSERVATIONS = new Map([
    ["consent-frame-not-loaded", "reports only a frame the capture refused to load"],
    ["consent-google-consent-denied-after-reject", "reports only a positive observation"],
]);

const everyState = (build: (state: ConsentState) => StateCapture): ConsentCapture["states"] =>
    Object.fromEntries(CONSENT_STATES.map((state) => [state, build(state)])) as ConsentCapture["states"];

const DEGRADED: Record<string, ConsentCapture> = {
    "a browser that was not available": makeCapture({ states: everyState((state) => ({ reason: "browser-unavailable", state, status: "not-tested" })) }),
    "only a bot challenge came back": makeCapture({ states: everyState((state) => captured(state, [makeSnapshot({ challengePage: true, state })])) }),
    "states captured without a snapshot": makeCapture({ states: everyState((state) => ({ snapshots: [], state, status: "captured" })) }),
};

/** Rules that read the buttons of the banner: when the banner was recognised but not read, they cannot judge, and an empty answer would read as a pass. */
const BANNER_READERS = [
    "consent-added-without-click",
    "consent-added-without-click-at",
    "consent-asked-again-after-reject",
    "consent-button-values",
    "consent-choice-changes-nothing",
    "consent-google-consent-after-reject",
    "consent-pre-ticked-toggle",
    "consent-reject-first-layer",
    "consent-reject-first-layer-at",
    "consent-reject-label",
    "consent-services-vs-hosts",
    "consent-withdrawal-control",
];

/**
 * Rules that read requests, cookies and headers, not the banner's buttons: an unread banner changes nothing for them, so an empty answer
 * is a result. A new rule has to be put on one of the two lists; the test below fails until it is.
 */
const READS_NO_BUTTONS = [
    "consent-cookie-lifetime",
    "consent-frame-not-loaded",
    "consent-google-consent-denied-after-reject",
    "consent-google-consent-mode-before-choice",
    "consent-gpc-signal",
    "consent-high-risk-question-ch",
    "consent-information-and-refusal-ch",
    "consent-legal-links-covered",
    "consent-storage-before-choice-at",
    "consent-storage-before-click",
    "consent-third-party-before-choice-at",
    "consent-third-party-before-click",
    "consent-tcf-consent-before-choice",
    "consent-tcf-consent-after-reject",
    "consent-fingerprinting-before-choice",
];

const withNone = (snapshot: Partial<PageSnapshot>): ConsentCapture =>
    makeCapture({ states: { ...makeCapture().states, none: captured("none", [makeSnapshot({ bannerCoversViewport: false, ...snapshot })]) } });

/** The banner was recognised and the capture saw no button of it: it was not read, or the search for a late banner was skipped. */
const UNREAD: Record<string, ConsentCapture> = {
    "a banner that was recognised and not read": withNone({ buttons: [] }),
    "a search for a late banner that was skipped": withNone({ buttons: [], isBannerSearchSkipped: true }),
};

describe('a rule that reads the banner says "not tested" when it was not read', () => {
    for (const [name, capture] of Object.entries(UNREAD)) {
        for (const rule of consentRules.filter(({ id }) => BANNER_READERS.includes(id))) {
            it(`${rule.id} for ${name}`, () => {
                expect(rule.evaluate(capture).map((result) => result.state)).toStrictEqual(["not-tested"]);
            });
        }
    }

    it("is not asked again after a reject when the reload was cut short", () => {
        const noReload = makeCapture({ states: { ...makeCapture().states, reject: captured("reject", [makeSnapshot({ phase: "after-click" })]) } });
        const rule = consentRules.find(({ id }) => id === "consent-asked-again-after-reject");

        expect(rule?.evaluate(noReload).map((result) => result.state)).toStrictEqual(["not-tested"]);
    });

    it("has every rule of the registry on exactly one of the two lists", () => {
        const ids = consentRules.map(({ id }) => id).sort();

        expect([...BANNER_READERS, ...READS_NO_BUTTONS].sort()).toStrictEqual(ids);
    });
});

describe("a consent rule never reads as clean for a check that did not run", () => {
    for (const [name, capture] of Object.entries(DEGRADED)) {
        describe(name, () => {
            for (const rule of consentRules.filter(({ id }) => !OBSERVATIONS.has(id))) {
                it(`${rule.id} says "not tested"`, () => {
                    const results = rule.evaluate(capture);

                    expect(results.length).toBeGreaterThan(0);
                    expect(results.map((result) => result.state)).toStrictEqual(results.map(() => "not-tested"));
                    expect(results.every((result) => typeof result.values.reason === "string")).toBe(true);
                });
            }
        });
    }

    it("lists only rules that exist", () => {
        const ids = new Set(consentRules.map(({ id }) => id));

        expect([...OBSERVATIONS.keys()].filter((id) => !ids.has(id))).toStrictEqual([]);
    });
});
