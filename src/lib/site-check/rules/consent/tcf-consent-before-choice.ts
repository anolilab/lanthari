import { guarded, inPhase, STEP, tdddg } from "@/lib/site-check/rules/consent/shared";
import { consentedTcStrings, strongestTcString } from "@/lib/site-check/rules/consent/tcf";
import type { ConsentCapture } from "@/lib/site-check/snapshot";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

const evaluate = (capture: ConsentCapture): RuleResult[] => {
    const best = strongestTcString(consentedTcStrings(inPhase(capture, "none", "first-load")));

    if (best === undefined) {
        return [];
    }

    return [
        {
            state: "found",
            values: {
                purposeCount: best.purposeConsentIds.length,
                vendorCount: best.vendorConsentCount,
                url: capture.origin,
                vendorListVersion: best.vendorListVersion,
            },
        },
    ];
};

const tcfConsentBeforeChoice: RuleDefinition<ConsentCapture> = {
    basis: [tdddg("§ 25 Abs. 1")],
    evaluate: guarded({ phases: [["none", "first-load"]], states: ["none"] }, evaluate),
    fix: {
        change: {
            de: "Im Consent-Manager einstellen, dass eine TCF-Zeichenkette vor der Auswahl keine Einwilligungen für Zwecke oder Anbieter enthält und erst nach einer ausdrücklichen Zustimmung gesetzt wird. Welche Voreinstellung zulässig ist, entscheidet die Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt.",
            en: "In the consent manager, make sure a TCF string records no consent for purposes or vendors before a choice and is written only after explicit consent. A data protection officer or a lawyer decides which default is permissible.",
        },
        location: "consent",
        requiresHumanReview: true,
        verify: {
            de: "Beim ersten Aufruf der Seite ohne Klick im Banner enthält die TCF-Zeichenkette in Cookies und Speicher keine Einwilligung für einen Zweck oder Anbieter.",
            en: "On the first load of the page without a click in the banner, the TCF string in cookies and storage records no consent for any purpose or vendor.",
        },
    },
    group: "consent",
    id: "consent-tcf-consent-before-choice",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Vor jeder Auswahl im Banner verzeichnet die TCF-Zeichenkette auf `{url}` Einwilligungen für {purposeCount} Zwecke und {vendorCount} Anbieter (Anbieterlisten-Version {vendorListVersion}).",
            recommendation:
                "Die Voreinstellung des Consent-Managers prüfen und die Zeichenkette erst nach einer ausdrücklichen Auswahl mit Einwilligungen setzen.",
            title: "Die TCF-Zeichenkette enthält Einwilligungen vor jeder Auswahl",
        },
        en: {
            observation:
                "Before any choice in the banner, the TCF string on `{url}` records consent for {purposeCount} purposes and {vendorCount} vendors (vendor list version {vendorListVersion}).",
            recommendation: "Check the consent manager's default and write the string with consents only after an explicit choice.",
            title: "The TCF string records consent before any choice",
        },
    },
    needsLegalReview: true,
    severity: "high",
    stepKey: STEP.beforeClick,
};

export default tcfConsentBeforeChoice;
