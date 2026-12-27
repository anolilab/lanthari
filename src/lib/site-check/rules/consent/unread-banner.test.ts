import { describe, expect, it } from "vitest";

import buttonValues from "@/lib/site-check/rules/consent/button-values";
import { acceptButton, button, rejectButton } from "@/lib/site-check/rules/consent/fixtures";
import rejectFirstLayer from "@/lib/site-check/rules/consent/reject-first-layer";
import servicesVsHosts from "@/lib/site-check/rules/consent/services-vs-hosts";
import type { CapturedButton, CapturedRequest, PageSnapshot } from "@/lib/site-check/snapshot";
import { captured, makeCapture, makeSnapshot } from "@/lib/site-check/snapshot-fixture";
import type { RuleDefinition } from "@/lib/site-check/types";
import type { ConsentCapture } from "@/lib/site-check/snapshot";

const withNone = (snapshot: Partial<PageSnapshot>): ConsentCapture =>
    makeCapture({ states: { ...makeCapture().states, none: captured("none", [makeSnapshot({ bannerCoversViewport: false, ...snapshot })]) } });

/** A button of the page's own content, outside any banner: it has no layer, and it is not in the viewport, so it does not make the banner count as shown (`isBannerShown`). */
const pageButton = (text: string): CapturedButton => button(text, { isInViewport: false, layer: undefined });

const outcome = (rule: RuleDefinition<ConsentCapture>, capture: ConsentCapture) => rule.evaluate(capture).map((result) => [result.state, result.values.reason]);

describe("consent-reject-first-layer when the banner was recognised but not read", () => {
    it("is not tested when the page has only a menu button", () => {
        expect(outcome(rejectFirstLayer, withNone({ buttons: [pageButton("Menü")] }))).toStrictEqual([["not-tested", "button-missing"]]);
    });

    it("is not tested, and gives no finding, when a button of the page outside the banner reads as accept", () => {
        expect(outcome(rejectFirstLayer, withNone({ buttons: [pageButton("Menü"), pageButton("Alle akzeptieren")] }))).toStrictEqual([
            ["not-tested", "button-missing"],
        ]);
    });
});

describe("consent-button-values when the banner was recognised but not read", () => {
    it("is not tested when the page has only a menu button", () => {
        expect(outcome(buttonValues, withNone({ buttons: [pageButton("Menü")] }))).toStrictEqual([["not-tested", "button-missing"]]);
    });

    it("is not tested, and compares nothing, when buttons of the page outside the banner read as accept and reject", () => {
        expect(outcome(buttonValues, withNone({ buttons: [pageButton("Menü"), pageButton("Alle akzeptieren"), pageButton("Ablehnen")] }))).toStrictEqual([
            ["not-tested", "button-missing"],
        ]);
    });
});

describe("consent-services-vs-hosts when the banner text was not read", () => {
    const request = (host: string): CapturedRequest => {
        return { aborted: false, host, party: "third", phase: "first-load", resourceType: "script", status: 200, url: `https://${host}/lib.js` };
    };

    it("is not tested, not 'not found', for a host whose name the page text lacks", () => {
        const results = servicesVsHosts.evaluate(withNone({ buttons: [pageButton("Menü")], requests: [request("cdn.vendor-example.test")] }));

        expect(results.map((result) => result.state)).toStrictEqual(["not-tested"]);
    });
});

describe("the same rules when the banner was read", () => {
    const banner = (overrides: Partial<PageSnapshot> = {}): ConsentCapture =>
        withNone({ buttons: [pageButton("Menü"), acceptButton(), rejectButton()], ...overrides });

    it("reject-first-layer finds the reject button of the banner and ignores the page's own button", () => {
        expect(outcome(rejectFirstLayer, banner())).toStrictEqual([]);
        expect(outcome(rejectFirstLayer, banner({ buttons: [pageButton("Ablehnen"), acceptButton()] }))).toStrictEqual([
            ["not-found-by-text-search", undefined],
        ]);
    });

    it("button-values compares the banner's accept and reject, not a button outside it", () => {
        const [result] = buttonValues.evaluate(
            banner({ buttons: [pageButton("Alle akzeptieren"), acceptButton({ fontWeight: 700 }), rejectButton({ fontSize: 14 })] }),
        );

        expect(result).toMatchObject({ state: "owner-question", values: { acceptFontWeight: 700, rejectFontSize: 14, rejectLayer: "first" } });
    });

    it("services-vs-hosts still reports a host the page text lacks", () => {
        const results = servicesVsHosts.evaluate(
            banner({
                requests: [
                    {
                        aborted: false,
                        host: "cdn.vendor-example.test",
                        party: "third",
                        phase: "first-load",
                        resourceType: "script",
                        status: 200,
                        url: "https://cdn.vendor-example.test/lib.js",
                    },
                ],
            }),
        );

        expect(results.map((result) => result.state)).toStrictEqual(["not-found-by-text-search"]);
    });
});
