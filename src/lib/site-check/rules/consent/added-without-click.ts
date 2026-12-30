import { truncateQuote } from "@/lib/site-check/message";
import { cookiesOf, dsk, guarded, requestsOf, STEP, storageOf, thirdPartyHosts } from "@/lib/site-check/rules/consent/shared";
import type { ConsentCapture } from "@/lib/site-check/snapshot";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";
import { LEGAL_REVIEW_SENTENCE } from "@/lib/site-check/rules/legal/notice";

/**
 * C12 of plan 003. What appears while the visitor keeps using the site and clicks nothing in the banner: third-party
 * hosts, cookies and storage entries that are there after a reload but were not there on the first load, in the state
 * where nothing was clicked. The consent tool's own entries are ignored. The capture has no phase for scrolling, so
 * the reload stands for continued use (a request for a capture field is in the final message of the builder).
 */
const evaluate = (capture: ConsentCapture): RuleResult[] => {
    const hosts = new Set(thirdPartyHosts(requestsOf(capture, "none", "first-load")));
    const cookies = new Set(
        cookiesOf(capture, "none", "first-load")
            .filter((cookie) => !cookie.belongsToConsentTool)
            .map((cookie) => `${cookie.name} @ ${cookie.domain}`),
    );
    const entries = new Set(storageOf(capture, "none", "first-load").map((entry) => `${entry.kind}|${entry.key}`));

    return [
        ...thirdPartyHosts(requestsOf(capture, "none", "after-reload"))
            .filter((host) => !hosts.has(host))
            .map((host): RuleResult => {
                return { state: "found", values: { item: truncateQuote(host), kind: "host" } };
            }),
        ...cookiesOf(capture, "none", "after-reload")
            .filter((cookie) => !cookie.belongsToConsentTool && !cookies.has(`${cookie.name} @ ${cookie.domain}`))
            .map((cookie): RuleResult => {
                return { state: "found", values: { item: truncateQuote(`${cookie.name} @ ${cookie.domain}`), kind: "cookie" } };
            }),
        ...storageOf(capture, "none", "after-reload")
            .filter((entry) => !entry.belongsToConsentTool && !entries.has(`${entry.kind}|${entry.key}`))
            .map((entry): RuleResult => {
                return { state: "found", values: { item: truncateQuote(entry.key), kind: entry.kind } };
            }),
    ];
};

const addedWithoutClick: RuleDefinition<ConsentCapture> = {
    basis: [dsk("Rz. 45")],
    evaluate: guarded(
        {
            phases: [
                ["none", "first-load"],
                ["none", "after-reload"],
            ],
            states: ["none"],
        },
        evaluate,
    ),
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
    id: "consent-added-without-click",
    kind: "measured",
    messages: {
        de: {
            observation: "Ohne einen Klick im Banner kam beim erneuten Laden der Seite `{item}` (`{kind}`) hinzu, das beim ersten Laden noch nicht da war.",
            recommendation: `Prüfen, ob diese Verbindung oder dieser Eintrag erst nach einer Einwilligung entstehen darf. Weiternutzen oder Scrollen gilt nicht als Einwilligung. ${LEGAL_REVIEW_SENTENCE.de}`,
            title: "Ohne Klick im Banner kommt nach dem erneuten Laden etwas hinzu",
        },
        en: {
            observation: "With no click in the banner, `{item}` (`{kind}`) appeared when the page was loaded again, which was not there on the first load.",
            recommendation: `Check whether this connection or entry may arise only after consent. Continued use or scrolling does not count as consent. ${LEGAL_REVIEW_SENTENCE.en}`,
            title: "Something is added after a reload with no click in the banner",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: STEP.beforeClick,
};

export default addedWithoutClick;
