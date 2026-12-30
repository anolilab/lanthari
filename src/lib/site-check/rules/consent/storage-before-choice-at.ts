import { BEFORE_CHOICE_BASIS, closing, EXCEPTION_SENTENCE, TKG_CONSENT_SENTENCE } from "@/lib/site-check/rules/consent/austria";
import { STEP } from "@/lib/site-check/rules/consent/shared";
import storageBeforeClick from "@/lib/site-check/rules/consent/storage-before-click";
import type { ConsentCapture } from "@/lib/site-check/snapshot";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * The Austrian counterpart of `consent-storage-before-click`: the same detection (cookies and storage entries that exist before any click, the
 * consent tool's own and a framework's working storage included or left out as there), with the basis TKG 2021 § 165 Abs. 3.
 */
const storageBeforeChoiceAt: RuleDefinition<ConsentCapture> = {
    basis: BEFORE_CHOICE_BASIS,
    evaluate: storageBeforeClick.evaluate,
    fix: {
        change: {
            de: "Braucht der Eintrag eine Einwilligung, ihn erst nach der Entscheidung im Banner setzen, im Skript, das ihn schreibt, oder bei einem `Set-Cookie` des Servers erst für die Antwort nach der Zustimmung. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "If the entry needs consent, set it only after the choice in the banner, in the script that writes it or, for a server `Set-Cookie`, only in the response after consent. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "consent",
        requiresHumanReview: true,
        verify: {
            de: "Bei einem frischen Besuch ohne Klick im Banner fehlt der Eintrag in den Cookies und im Speicher der Entwicklerwerkzeuge und erscheint erst nach der Zustimmung.",
            en: "On a fresh visit with no click in the banner, the entry is missing from the cookies and storage of the developer tools and appears only after consent.",
        },
    },
    group: "consent",
    id: "consent-storage-before-choice-at",
    kind: "measured",
    messages: {
        de: {
            observation: `Vor jeder Entscheidung im Banner lag \`{name}\` ({kind}, Domain \`{domain}\`, Partei \`{party}\`) auf dem Gerät. Ablauf \`{expires}\`, Wert wie eine Kennung aufgebaut \`{idShaped}\`.{databaseNoteDe} ${TKG_CONSENT_SENTENCE.de}`,
            recommendation: `Prüfen, ob für diesen Eintrag eine Einwilligung nötig ist. Wenn ja, ihn erst nach der Zustimmung setzen. ${EXCEPTION_SENTENCE.de} ${closing("de")}`,
            title: "Vor jeder Entscheidung im Banner wird etwas auf dem Gerät gespeichert",
        },
        en: {
            observation: `Before any choice in the banner, \`{name}\` ({kind}, domain \`{domain}\`, party \`{party}\`) was on the device. Expires \`{expires}\`, value shaped like an identifier \`{idShaped}\`.{databaseNoteEn} ${TKG_CONSENT_SENTENCE.en}`,
            recommendation: `Check whether this entry needs consent. If it does, set it only after consent is given. ${EXCEPTION_SENTENCE.en} ${closing("en")}`,
            title: "Something is stored on the device before any choice in the banner",
        },
    },
    needsLegalReview: true,
    onlyIn: ["at"],
    severity: "medium",
    stepKey: STEP.beforeClick,
};

export default storageBeforeChoiceAt;
