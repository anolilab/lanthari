import addedWithoutClick from "@/lib/site-check/rules/consent/added-without-click";
import { BEFORE_CHOICE_BASIS, closing, CONNECTION_SENTENCE, EXCEPTION_SENTENCE, TKG_CONSENT_SENTENCE } from "@/lib/site-check/rules/consent/austria";
import { STEP } from "@/lib/site-check/rules/consent/shared";
import type { ConsentCapture } from "@/lib/site-check/snapshot";
import type { RuleDefinition } from "@/lib/site-check/types";

/** The Austrian counterpart of `consent-added-without-click`: the same detection (what appears after a reload with no click in the banner), with the basis TKG 2021 § 165 Abs. 3. */
const addedWithoutClickAt: RuleDefinition<ConsentCapture> = {
    basis: BEFORE_CHOICE_BASIS,
    evaluate: addedWithoutClick.evaluate,
    fix: {
        change: {
            de: "Im Skript der Seite, das nach dem Laden Verbindungen oder Einträge hinzufügt, alles, was eine Einwilligung braucht, erst nach der Zustimmung im Banner starten. Weiternutzen oder Scrollen gilt nicht als Einwilligung. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "In the page script that adds connections or entries after loading, start whatever needs consent only after consent is given in the banner. Continued use or scrolling does not count as consent. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "consent",
        requiresHumanReview: true,
        verify: {
            de: "Nach einem Neuladen ohne Klick im Banner zeigen der Netzwerk-Tab keine neuen fremden Hosts und die Entwicklerwerkzeuge keine neuen Cookies oder Speichereinträge gegenüber dem ersten Laden.",
            en: "After a reload with no click in the banner, the network tab shows no new third-party hosts and the developer tools show no new cookies or storage entries compared with the first load.",
        },
    },
    group: "consent",
    id: "consent-added-without-click-at",
    kind: "measured",
    messages: {
        de: {
            observation: `Ohne eine Entscheidung im Banner kam beim erneuten Laden der Seite \`{item}\` (\`{kind}\`) hinzu, das beim ersten Laden noch nicht da war. ${TKG_CONSENT_SENTENCE.de}`,
            recommendation: `Prüfen, ob diese Verbindung oder dieser Eintrag erst nach einer Einwilligung entstehen darf. Weiternutzen oder Scrollen ist keine aktive Einwilligung. ${EXCEPTION_SENTENCE.de} ${CONNECTION_SENTENCE.de} ${closing("de")}`,
            title: "Ohne Entscheidung im Banner kommt nach dem erneuten Laden etwas hinzu",
        },
        en: {
            observation: `With no choice in the banner, \`{item}\` (\`{kind}\`) appeared when the page was loaded again, which was not there on the first load. ${TKG_CONSENT_SENTENCE.en}`,
            recommendation: `Check whether this connection or entry may arise only after consent. Continued use or scrolling is not active consent. ${EXCEPTION_SENTENCE.en} ${CONNECTION_SENTENCE.en} ${closing("en")}`,
            title: "Something is added after a reload with no choice in the banner",
        },
    },
    needsLegalReview: true,
    onlyIn: ["at"],
    severity: "medium",
    stepKey: STEP.beforeClick,
};

export default addedWithoutClickAt;
