import { truncateQuote } from "@/lib/site-check/message";
import { cookiesOf, dsk, guarded, requestsOf, STEP, storageOf, thirdPartyHosts, uniqueBy } from "@/lib/site-check/rules/consent/shared";
import type { CapturePhase, ConsentCapture, ConsentState } from "@/lib/site-check/snapshot";
import { CONSENT_STATES } from "@/lib/site-check/snapshot";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";
import { LEGAL_REVIEW_SENTENCE } from "@/lib/site-check/rules/legal/notice";

/**
 * C03 of plan 003. Compares the load after the reload across the four states and reports what is there in every one of
 * them, so the choice in the banner changed nothing for it. The consent tool's own cookies and storage are ignored.
 * Only that load is compared: the first load comes before any click in every state, so it cannot show what a choice
 * changed, and an item that a refusal removes later (a tracker that stops once the choice is stored) would show up in
 * it as unchanged. A capture without that load in every state is not tested. A third-party host is high only when
 * something it sent runs or can carry data out; a host that sent only images, fonts, media or style sheets is medium:
 * it still receives the visitor's address, but nothing of it runs on the page.
 */

const PHASE: CapturePhase = "after-reload";

/** What a browser loads without running anything of the provider's: an image, a font, media or a style sheet. */
const STATIC_TYPES: ReadonlySet<string> = new Set(["font", "image", "media", "stylesheet"]);

interface Item {
    id: string;
    /** True when a third-party host sent something that runs or can carry data out (a script, a fetch, a beacon), not only static files. */
    isActive: boolean;
    isThirdParty: boolean;
    kind: "cookie" | "host" | "local" | "session";
}

const itemsOf = (capture: ConsentCapture, state: ConsentState, phase: CapturePhase): Item[] => [
    ...thirdPartyHosts(requestsOf(capture, state, phase)).map((host): Item => {
        const isActive = requestsOf(capture, state, phase).some(
            (request) => request.host === host && !request.aborted && !STATIC_TYPES.has(request.resourceType),
        );

        return { id: host, isActive, isThirdParty: true, kind: "host" };
    }),
    ...cookiesOf(capture, state, phase)
        .filter((cookie) => !cookie.belongsToConsentTool)
        .map((cookie): Item => {
            return { id: `${cookie.name} @ ${cookie.domain}`, isActive: true, isThirdParty: cookie.party === "third", kind: "cookie" };
        }),
    ...storageOf(capture, state, phase)
        .filter((entry) => !entry.belongsToConsentTool)
        .map((entry): Item => {
            return { id: entry.key, isActive: false, isThirdParty: false, kind: entry.kind };
        }),
];

const keyOf = (item: Item): string => `${item.kind}|${item.id}`;

/** The items that are there after the reload in all four states. */
const unchanged = (capture: ConsentCapture): Item[] => {
    const [first = [], ...others] = CONSENT_STATES.map((state) => itemsOf(capture, state, PHASE));
    const keysOthers = others.map((items) => new Set(items.map((item) => keyOf(item))));

    return first.filter((item) => keysOthers.every((keys) => keys.has(keyOf(item))));
};

const evaluate = (capture: ConsentCapture): RuleResult[] =>
    uniqueBy(unchanged(capture), keyOf).map((item): RuleResult => {
        return {
            severity: item.isThirdParty && item.isActive ? "high" : "medium",
            state: "found",
            values: { item: truncateQuote(item.id), kind: item.kind, phase: PHASE },
        };
    });

const choiceChangesNothing: RuleDefinition<ConsentCapture> = {
    basis: [dsk("Rz. 121-122")],
    evaluate: guarded(
        {
            banner: true,
            phases: CONSENT_STATES.map((state) => [state, PHASE] as const),
            states: CONSENT_STATES,
        },
        evaluate,
    ),
    fix: {
        change: {
            de: "Die Verbindung oder den Eintrag, der eine Einwilligung braucht, im Consent-Skript erst nach der Zustimmung laden und nach einer Ablehnung gar nicht. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "In the consent script, load the connection or entry that needs consent only after consent is given, and not at all after a refusal. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "consent",
        requiresHumanReview: true,
        verify: {
            de: "Nach dem Klick auf Ablehnen taucht der Host nicht im Netzwerk-Tab und der Eintrag nicht in den Cookies oder im Speicher der Entwicklerwerkzeuge auf.",
            en: "After clicking reject, the host does not appear in the network tab and the entry does not appear in the cookies or storage of the developer tools.",
        },
    },
    group: "consent",
    id: "consent-choice-changes-nothing",
    kind: "measured",
    messages: {
        de: {
            observation:
                "`{item}` (`{kind}`) war in allen vier Zuständen vorhanden, nämlich ohne Klick, nach Ablehnen, nach Akzeptieren und mit dem Signal Global Privacy Control, gemessen in der Phase `{phase}`. Der Banner hat daran nichts geändert.",
            recommendation: `Prüfen, ob dieser Eintrag erst nach einer Einwilligung geladen werden muss, und ihn dann bei Ablehnung nicht laden. ${LEGAL_REVIEW_SENTENCE.de}`,
            title: "Die Auswahl im Banner ändert nichts an einigen Verbindungen und Einträgen",
        },
        en: {
            observation:
                "`{item}` (`{kind}`) was present in all four states, that is with no click, after reject, after accept and with the Global Privacy Control signal, measured in the phase `{phase}`. The banner changed nothing for it.",
            recommendation: `Check whether this item must wait for consent, and if so do not load it after a refusal. ${LEGAL_REVIEW_SENTENCE.en}`,
            title: "The choice in the banner changes nothing for some connections and entries",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: STEP.beforeClick,
};

export default choiceChangesNothing;
