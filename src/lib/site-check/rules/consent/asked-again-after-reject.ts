import { isBannerShown } from "@/lib/site-check/capture/banner-shown";
import { truncateQuote } from "@/lib/site-check/message";
import { dskTelemedien2021, guarded, inPhase, notTested, STEP, uniqueBy } from "@/lib/site-check/rules/consent/shared";
import type { ConsentCapture } from "@/lib/site-check/snapshot";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * C10 of plan 003. Whether the banner is shown again after a reject and a reload. The banner counts as shown when it
 * covers the viewport or a button that reads as accept or reject is in the viewport. No version of the
 * guidance sets an interval for asking again, so this is an observation: whether it is allowed is for the owner. A
 * capture without the reload after reject is `not-tested`, and so is one whose read after the reload is marked
 * `isBannerSearchSkipped`: the search for a banner that comes late was skipped for lack of time, or a slow reload cut the
 * wait before the read short. Such a read cannot say that the banner did not come back, and it cannot say that it did
 * either, since a banner in a read that early may be one the page closes a moment later. The mark wins over a banner in the read.
 */
const evaluate = (capture: ConsentCapture): RuleResult[] => {
    const snapshots = inPhase(capture, "reject", "after-reload");

    if (snapshots.some((snapshot) => snapshot.isBannerSearchSkipped === true)) {
        return notTested(capture, "banner-wait-skipped");
    }

    return uniqueBy(
        snapshots.filter((snapshot) => isBannerShown(snapshot)),
        (snapshot) => snapshot.url,
    ).map((snapshot): RuleResult => {
        return { state: "found", values: { url: truncateQuote(snapshot.url) } };
    });
};

const askedAgainAfterReject: RuleDefinition<ConsentCapture> = {
    basis: [dskTelemedien2021],
    evaluate: guarded({ banner: true, phases: [["reject", "after-reload"]], states: ["reject"] }, evaluate),
    fix: {
        change: {
            de: "Im Skript des Banners die Ablehnung speichern, ohne eine Kennung zu setzen, etwa als Eintrag mit festem Wert statt einer eindeutigen Nummer, und beim Laden vor dem Anzeigen des Banners prüfen. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "In the banner script, remember the refusal without setting an identifier, for example as an entry with a fixed value instead of a unique number, and check it on load before the banner is shown. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "consent",
        requiresHumanReview: true,
        verify: {
            de: "Nach dem Ablehnen und einem Neuladen bleibt der Banner geschlossen, und der gespeicherte Eintrag enthält keine eindeutige Kennung.",
            en: "After rejecting and reloading, the banner stays closed, and the stored entry holds no unique identifier.",
        },
    },
    group: "consent",
    id: "consent-asked-again-after-reject",
    kind: "measured",
    messages: {
        de: {
            observation: "Auf `{url}` wurde der Banner nach dem Ablehnen und einem erneuten Laden der Seite wieder angezeigt.",
            recommendation:
                "Prüfen, ob die Ablehnung gespeichert werden soll, ohne eine Kennung zu setzen, damit der Banner nicht bei jedem Besuch erneut erscheint. Die Orientierungshilfe nennt dafür keinen Zeitraum.",
            title: "Der Banner erscheint nach dem Ablehnen erneut",
        },
        en: {
            observation: "On `{url}`, the banner was shown again after rejecting and reloading the page.",
            recommendation:
                "Check whether the refusal should be remembered without setting an identifier, so that the banner does not appear at every visit. The guidance sets no interval for this.",
            title: "The banner appears again after rejecting",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: STEP.withdrawal,
};

export default askedAgainAfterReject;
