import { isBannerShown } from "@/lib/site-check/capture/banner-shown";
import { guarded, inPhase, READ_ON, requestsOf, STEP, thirdPartyHosts } from "@/lib/site-check/rules/consent/shared";
import type { ConsentCapture } from "@/lib/site-check/snapshot";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * C14 of plan 003. With the Global Privacy Control signal sent and nothing clicked: whether the banner was shown, and
 * which third-party hosts were contacted compared with the state where no signal was sent. Observation only and no
 * legal claim: no source read for these rules says what a site must do with the signal. The report lists it as an item
 * for the owner, with the lowest severity.
 *
 * It speaks only when the signal changed something: the banner is shown in one load and not in the other, or a host is
 * contacted in only one of them. The banner counts only where both loads looked for it alike: a banner that was late in the
 * load without the signal (`isBannerLate`: the capture waited for it) is missing from the load with the signal for that reason
 * alone, since that load waits no longer than the page's load. A site that behaves the same with and without the signal has nothing to tell the owner
 * here (the hosts it contacts before a click are the business of `consent-third-party-before-click`), so the rule gives
 * no result, not a row of zeros.
 */
const evaluate = (capture: ConsentCapture): RuleResult[] => {
    const without = thirdPartyHosts(requestsOf(capture, "none", "first-load"));
    const withSignal = thirdPartyHosts(requestsOf(capture, "gpc", "first-load"));
    const withoutSet = new Set(without);
    const withSignalSet = new Set(withSignal);
    const isShown = inPhase(capture, "gpc", "first-load").some((snapshot) => isBannerShown(snapshot));
    const withoutSignalLoads = inPhase(capture, "none", "first-load");
    const isShownWithout = withoutSignalLoads.some((snapshot) => isBannerShown(snapshot));
    // The load without the signal waits for a banner that shows late and the load with the signal does not, so then the banner says nothing about the signal.
    const isBannerComparable = !withoutSignalLoads.some((snapshot) => snapshot.isBannerLate === true);
    const onlyWith = withSignal.filter((host) => !withoutSet.has(host)).length;
    const onlyWithout = without.filter((host) => !withSignalSet.has(host)).length;

    if (onlyWith === 0 && onlyWithout === 0 && (isShown === isShownWithout || !isBannerComparable)) {
        return [];
    }

    return [
        {
            state: "owner-question",
            values: {
                bannerShown: String(isShown),
                bannerWithoutDe: isShownWithout ? "ja" : "nein",
                bannerWithoutEn: isShownWithout ? "yes" : "no",
                onlyWith,
                onlyWithout,
                without: without.length,
                withSignal: withSignal.length,
            },
        },
    ];
};

const gpcSignal: RuleDefinition<ConsentCapture> = {
    basis: [
        {
            kind: "note",
            readOn: READ_ON,
            reference: "Nur eine Beobachtung. Keine gelesene Quelle regelt, was eine Seite mit dem Signal tun muss",
            referenceEn: "Observation only. No source that was read says what a site must do with the signal",
        },
    ],
    evaluate: guarded(
        {
            banner: true,
            phases: [
                ["none", "first-load"],
                ["gpc", "first-load"],
            ],
            states: ["none", "gpc"],
        },
        evaluate,
    ),
    fix: {
        change: {
            de: "Prüfen, ob der Unterschied gewollt ist, und festhalten, ob die Seite das Signal Global Privacy Control beachten soll. Falls ja, im Consent-Skript `navigator.globalPrivacyControl` auswerten und Dienste, die eine Einwilligung brauchen, dann nicht laden.",
            en: "Check whether the difference is intended, and record whether the site should honour the Global Privacy Control signal. If it should, evaluate `navigator.globalPrivacyControl` in the consent script and do not load services that need consent.",
        },
        location: "consent",
        verify: {
            de: "Wurde entschieden, das Signal zu beachten: In einem Browser, der es sendet, entspricht das Verhalten vor einem Klick dem nach dem Ablehnen, und die Entscheidung ist festgehalten.",
            en: "If it was decided to honour the signal: in a browser that sends it, the behaviour before any click matches the behaviour after rejecting, and the decision is on record.",
        },
    },
    group: "consent",
    id: "consent-gpc-signal",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Mit dem Signal Global Privacy Control verhielt sich die Seite vor jedem Klick anders als ohne. Der Banner war mit dem Signal sichtbar `{bannerShown}`, ohne das Signal sichtbar: {bannerWithoutDe}. Verbindungen zu Fremdanbietern gab es ohne Signal {without} und mit Signal {withSignal}. Nur ohne Signal waren es {onlyWithout}, nur mit Signal {onlyWith}. Das ist eine Beobachtung ohne rechtliche Aussage.",
            recommendation:
                "Prüfen, ob der Unterschied gewollt ist, und entscheiden, ob die Seite das Signal beachten soll. Dazu wird hier keine Aussage gemacht.",
            title: "Die Seite verhält sich mit dem Signal Global Privacy Control anders",
        },
        en: {
            observation:
                "With the Global Privacy Control signal the site behaved differently before any click than without it. With the signal the banner was visible `{bannerShown}`, without the signal it was visible: {bannerWithoutEn}. Connections to third parties, without the signal {without}, with the signal {withSignal}, of which only without the signal {onlyWithout}, only with the signal {onlyWith}. This is an observation with no legal statement.",
            recommendation:
                "Check whether the difference is intended and decide whether the site should honour the signal. No statement is made about it here.",
            title: "The site behaves differently with the Global Privacy Control signal",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: STEP.signals,
};

export default gpcSignal;
