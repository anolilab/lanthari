import { guarded, inPhase, STEP, tdddg } from "@/lib/site-check/rules/consent/shared";
import { consentedTcStrings, strongestTcString } from "@/lib/site-check/rules/consent/tcf";
import type { ConsentCapture } from "@/lib/site-check/snapshot";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

const evaluate = (capture: ConsentCapture): RuleResult[] => {
    const best = strongestTcString(consentedTcStrings(inPhase(capture, "reject", "after-reload")));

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

const tcfConsentAfterReject: RuleDefinition<ConsentCapture> = {
    basis: [tdddg("§ 25 Abs. 1")],
    evaluate: guarded({ banner: true, phases: [["reject", "after-reload"]], states: ["reject"] }, evaluate),
    fix: {
        change: {
            de: "Im Consent-Manager einstellen, dass eine Ablehnung die TCF-Zeichenkette auf keine Einwilligung für Zwecke oder Anbieter setzt und gespeicherte Einwilligungen aus der Zeichenkette entfernt. Welche Einstellung zulässig ist, entscheidet die Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt.",
            en: "In the consent manager, make sure a refusal leaves the TCF string without consent for any purpose or vendor and removes stored consents from the string. A data protection officer or a lawyer decides which setting is permissible.",
        },
        location: "consent",
        requiresHumanReview: true,
        verify: {
            de: "Nach dem Ablehnen im Banner und einem Neuladen enthält die TCF-Zeichenkette in Cookies und Speicher keine Einwilligung für einen Zweck oder Anbieter.",
            en: "After rejecting in the banner and reloading, the TCF string in cookies and storage records no consent for any purpose or vendor.",
        },
    },
    group: "consent",
    id: "consent-tcf-consent-after-reject",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Nach dem Ablehnen im Banner verzeichnet die TCF-Zeichenkette auf `{url}` weiterhin Einwilligungen für {purposeCount} Zwecke und {vendorCount} Anbieter (Anbieterlisten-Version {vendorListVersion}).",
            recommendation: "Die Ablehnung im Consent-Manager so einstellen, dass die Zeichenkette keine Einwilligungen mehr enthält.",
            title: "Die TCF-Zeichenkette enthält nach dem Ablehnen noch Einwilligungen",
        },
        en: {
            observation:
                "After rejecting in the banner, the TCF string on `{url}` still records consent for {purposeCount} purposes and {vendorCount} vendors (vendor list version {vendorListVersion}).",
            recommendation: "Configure the refusal in the consent manager so the string no longer contains consents.",
            title: "The TCF string still records consent after rejecting",
        },
    },
    needsLegalReview: true,
    severity: "high",
    stepKey: STEP.beforeClick,
};

export default tcfConsentAfterReject;
