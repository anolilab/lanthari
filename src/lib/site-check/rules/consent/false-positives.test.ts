import { describe, expect, it } from "vitest";

import addedWithoutClick from "@/lib/site-check/rules/consent/added-without-click";
import choiceChangesNothing from "@/lib/site-check/rules/consent/choice-changes-nothing";
import legalLinksCovered from "@/lib/site-check/rules/consent/legal-links-covered";
import preTickedToggle from "@/lib/site-check/rules/consent/pre-ticked-toggle";
import rejectLabelAmbiguous from "@/lib/site-check/rules/consent/reject-label-ambiguous";
import { button } from "@/lib/site-check/rules/consent/fixtures";
import type {
    CapturedButton,
    CapturedLink,
    CapturedRequest,
    CapturedStorageEntry,
    CapturedToggle,
    ConsentCapture,
    ConsentState,
    PageSnapshot,
} from "@/lib/site-check/snapshot";
import { captured, makeCapture, makeSnapshot } from "@/lib/site-check/snapshot-fixture";
import type { RuleDefinition } from "@/lib/site-check/types";

/** Results of the consent rules that the first real run reported although they say nothing about consent. */

const toggle = (overrides: Partial<CapturedToggle>): CapturedToggle => {
    return { isChecked: true, isDisabled: false, isInBanner: true, kind: "checkbox", label: "Statistik", ...overrides };
};

const request = (host: string, resourceType: string): CapturedRequest => {
    return { aborted: false, host, party: "third", phase: "after-reload", resourceType, url: `https://${host}/x` };
};

const entry = (key: string, phase: CapturedStorageEntry["phase"]): CapturedStorageEntry => {
    return { belongsToConsentTool: false, key, kind: "session", phase, value: "{}" };
};

/** The same page in all four states, in the first load and after a reload, so a rule that compares states can run. */
const inAllStates = (overrides: (phase: PageSnapshot["phase"]) => Partial<PageSnapshot>): ConsentCapture => {
    const stateOf = (state: ConsentState) =>
        captured(
            state,
            (["first-load", "after-reload"] as const).map((phase) => makeSnapshot({ phase, state, ...overrides(phase) })),
        );

    return makeCapture({ states: { accept: stateOf("accept"), gpc: stateOf("gpc"), none: stateOf("none"), reject: stateOf("reject") } });
};

const run = (rule: RuleDefinition<ConsentCapture>, capture: ConsentCapture) => rule.evaluate(capture);

describe("a toggle that is not in the banner", () => {
    it("is not reported as a switch that was set before any input", () => {
        const none = captured("none", [
            makeSnapshot({ bannerCoversViewport: true, toggles: [toggle({ isInBanner: false, kind: "radio", label: "Deutsch" })] }),
        ]);

        expect(run(preTickedToggle, makeCapture({ states: { ...makeCapture().states, none } }))).toStrictEqual([]);
    });

    it("is not tested when the banner was not on the page when it was read, never clean", () => {
        const none = captured("none", [makeSnapshot({ toggles: [] })]);
        const results = run(preTickedToggle, makeCapture({ states: { ...makeCapture().states, none } }));

        expect(results.map((result) => [result.state, result.values.reason])).toStrictEqual([["not-tested", "button-missing"]]);
    });

    it("is reported when it sits in the banner", () => {
        const none = captured("none", [makeSnapshot({ toggles: [toggle({ isInBanner: true })] })]);
        const results = run(preTickedToggle, makeCapture({ states: { ...makeCapture().states, none } }));

        expect(results).toHaveLength(1);
        expect(results[0]?.values).toMatchObject({ label: "Statistik" });
    });
});

describe("a banner that was not on the page when it was read", () => {
    it("is not tested for an ambiguous reject label, never clean", () => {
        const none = captured("none", [makeSnapshot({ buttons: [] })]);
        const results = run(rejectLabelAmbiguous, makeCapture({ states: { ...makeCapture().states, none } }));

        expect(results.map((result) => [result.state, result.values.reason])).toStrictEqual([["not-tested", "button-missing"]]);
    });
});

/** A button of the page's own navigation, outside any banner: it has no layer. */
const navButton = (text: string): CapturedButton => button(text, { layer: undefined });

const settingsReject = (layer: CapturedButton["layer"]): CapturedButton => button("Einstellungen oder ablehnen", { layer });

describe("a recognised banner that was not on the page when it was read, on a page with other buttons", () => {
    const withNone = (snapshot: Partial<PageSnapshot>) =>
        makeCapture({ states: { ...makeCapture().states, none: captured("none", [makeSnapshot({ bannerCoversViewport: false, ...snapshot })]) } });

    it("is not tested for an ambiguous reject label: a menu button is not the banner's", () => {
        const results = run(rejectLabelAmbiguous, withNone({ buttons: [navButton("Menü")] }));

        expect(results.map((result) => [result.state, result.values.reason])).toStrictEqual([["not-tested", "button-missing"]]);
    });

    it("still reports an ambiguous label in a banner that was read", () => {
        const results = run(rejectLabelAmbiguous, withNone({ bannerCoversViewport: true, buttons: [settingsReject("first"), navButton("Menü")] }));

        expect(results.map((result) => result.values.label)).toStrictEqual(["Einstellungen oder ablehnen"]);
    });

    it("still reports an ambiguous label when the banner is on screen but its container was not named", () => {
        const results = run(rejectLabelAmbiguous, withNone({ bannerCoversViewport: true, buttons: [settingsReject(undefined)] }));

        expect(results).toHaveLength(1);
    });

    it("is not tested for legal links that nothing covers because the banner was not there", () => {
        const links: CapturedLink[] = [{ href: "https://example.test/impressum", isReachable: true, text: "Impressum" }];
        const results = run(legalLinksCovered, withNone({ buttons: [navButton("Menü")], links }));

        expect(results.map((result) => [result.state, result.values.reason])).toStrictEqual([["not-tested", "button-missing"]]);
    });

    it("reports a covered legal link even when the read does not show the banner", () => {
        const links: CapturedLink[] = [{ href: "https://example.test/impressum", isReachable: false, text: "Impressum" }];

        expect(run(legalLinksCovered, withNone({ buttons: [navButton("Menü")], links }))).toHaveLength(1);
    });

    it("is clean for reachable links when a button inside the banner was read, whatever its label", () => {
        const links: CapturedLink[] = [{ href: "https://example.test/impressum", isReachable: true, text: "Impressum" }];

        expect(run(legalLinksCovered, withNone({ buttons: [button("Verstanden", { layer: "first" })], links }))).toStrictEqual([]);
    });

    it("reports a legal link that the banner covers", () => {
        const links: CapturedLink[] = [{ href: "https://example.test/impressum", isReachable: false, text: "Impressum" }];

        expect(run(legalLinksCovered, withNone({ bannerCoversViewport: true, links }))).toHaveLength(1);
    });
});

describe("a framework's scroll position in session storage", () => {
    const withRouterEntry = (key: string) =>
        inAllStates((phase) => {
            return { storage: [entry(key, phase)] };
        });

    it("is not an entry the banner leaves unchanged", () => {
        expect(run(choiceChangesNothing, withRouterEntry("tsr-scroll-restoration-v1_3"))).toStrictEqual([]);
    });

    it("is not an entry added after a reload", () => {
        const none = captured("none", [
            makeSnapshot({ phase: "first-load" }),
            makeSnapshot({ phase: "after-reload", storage: [entry("tsr-scroll-restoration-v1_3", "after-reload")] }),
        ]);

        expect(run(addedWithoutClick, makeCapture({ states: { ...makeCapture().states, none } }))).toStrictEqual([]);
    });

    it("still reports an entry with another name, in both rules", () => {
        const results = run(choiceChangesNothing, withRouterEntry("visitor-profile"));
        const none = captured("none", [
            makeSnapshot({ phase: "first-load" }),
            makeSnapshot({ phase: "after-reload", storage: [entry("visitor-profile", "after-reload")] }),
        ]);

        expect(results.map((result) => result.values.item)).toStrictEqual(["visitor-profile"]);
        expect(run(addedWithoutClick, makeCapture({ states: { ...makeCapture().states, none } }))).toHaveLength(1);
    });
});

describe("a third-party host that is contacted in every state", () => {
    const severityOf = (types: string[]) => {
        const capture = inAllStates((phase) => {
            return { requests: phase === "after-reload" ? types.map((type) => request("cdn.vendor.test", type)) : [] };
        });

        return run(choiceChangesNothing, capture).map((result) => result.severity);
    };

    it("is medium when it sent only images, fonts, media or style sheets", () => {
        expect(severityOf(["image", "media"])).toStrictEqual(["medium"]);
        expect(severityOf(["font", "stylesheet"])).toStrictEqual(["medium"]);
    });

    it("is high when something it sent runs or carries data out", () => {
        expect(severityOf(["image", "script"])).toStrictEqual(["high"]);
        expect(severityOf(["fetch"])).toStrictEqual(["high"]);
        expect(severityOf(["ping"])).toStrictEqual(["high"]);
    });
});
