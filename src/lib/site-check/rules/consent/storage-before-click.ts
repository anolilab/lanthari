import { truncateQuote } from "@/lib/site-check/message";
import { classifyCookie, COOKIE_DATABASE } from "@/lib/site-check/vendors/cookies";
import { cookiesOf, dsk, expiryOf, guarded, isIdShaped, originHostOf, STEP, storageOf, tdddg, uniqueBy } from "@/lib/site-check/rules/consent/shared";
import type { ConsentCapture } from "@/lib/site-check/snapshot";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";
import { LEGAL_REVIEW_SENTENCE } from "@/lib/site-check/rules/legal/notice";

/**
 * C01 of plan 003. Cookies and local or session storage entries that exist before any click, with name, domain, party,
 * expiry and whether the value is shaped like an identifier. The consent tool's own entries are listed too: the DSK
 * says a consent cookie with a long-lived identifier is not seen as needed (Rz. 81). Whether an entry needs consent is
 * a question for the owner and a lawyer.
 *
 * For a cookie name, the observation also says what the Open Cookie Database (Apache-2.0) lists: category and vendor
 * when the entries agree, else a dash. Name collisions exist, so the note says the entry is about the name and not this
 * cookie. Nothing from the database is a legal classification: `Necessary` in that list is not "needs no consent".
 * A storage entry has no cookie name, so its note is empty and the observation omits the database clause.
 */
const databaseNote = (name: string, locale: "de" | "en"): string => {
    const classification = classifyCookie(name);
    const parts =
        classification === undefined
            ? []
            : [classification.category, classification.vendor].filter((part): part is string => part !== undefined && part !== "");
    const entry = parts.length === 0 ? "–" : parts.join(", ");
    const source = `${COOKIE_DATABASE.name} (${COOKIE_DATABASE.licence}, ${locale === "de" ? "Stand" : "read"} ${COOKIE_DATABASE.readOn})`;

    return locale === "de"
        ? ` Hinweis aus der ${source}, nur zum Namen: ${entry}. Der Eintrag gilt dem Namen, nicht diesem Cookie und sagt nicht, ob eine Einwilligung nötig ist.`
        : ` Note from the ${source}, on the name only: ${entry}. The entry is about the name, not this cookie, and says nothing about whether consent is needed.`;
};

const databaseValues = (name: string | undefined): { databaseNoteDe: string; databaseNoteEn: string } => ({
    databaseNoteDe: name === undefined ? "" : databaseNote(name, "de"),
    databaseNoteEn: name === undefined ? "" : databaseNote(name, "en"),
});

const evaluate = (capture: ConsentCapture): RuleResult[] => {
    const cookies = uniqueBy(cookiesOf(capture, "none", "first-load"), (cookie) => `${cookie.domain}|${cookie.name}`).map((cookie): RuleResult => {
        return {
            severity: cookie.party === "third" ? "high" : undefined,
            state: "found",
            values: {
                ...databaseValues(cookie.name),
                domain: truncateQuote(cookie.domain),
                expires: expiryOf(cookie),
                idShaped: String(isIdShaped(cookie.value)),
                kind: "cookie",
                name: truncateQuote(cookie.name),
                party: cookie.party,
            },
        };
    });
    const entries = uniqueBy(storageOf(capture, "none", "first-load"), (entry) => `${entry.kind}|${entry.key}`).map((entry): RuleResult => {
        return {
            state: "found",
            values: {
                ...databaseValues(undefined),
                domain: originHostOf(capture),
                expires: "-",
                idShaped: String(isIdShaped(entry.value)),
                kind: entry.kind,
                name: truncateQuote(entry.key),
                party: "first",
            },
        };
    });

    return [...cookies, ...entries];
};

const storageBeforeClick: RuleDefinition<ConsentCapture> = {
    basis: [tdddg("§ 25 Abs. 1"), dsk("Rz. 81")],
    evaluate: guarded({ phases: [["none", "first-load"]], states: ["none"] }, evaluate),
    fix: {
        change: {
            de: "Braucht der Eintrag eine Einwilligung, ihn erst nach dem Klick auf die Zustimmung setzen, im Skript, das ihn schreibt, oder bei einem `Set-Cookie` des Servers erst für die Antwort nach der Zustimmung. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "If the entry needs consent, set it only after the click that gives consent, in the script that writes it or, for a server `Set-Cookie`, only in the response after consent. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        location: "consent",
        requiresHumanReview: true,
        verify: {
            de: "Bei einem frischen Besuch ohne Klick im Banner fehlt der Eintrag in den Cookies und im Speicher der Entwicklerwerkzeuge und erscheint erst nach der Zustimmung.",
            en: "On a fresh visit with no click in the banner, the entry is missing from the cookies and storage of the developer tools and appears only after consent.",
        },
    },
    group: "consent",
    id: "consent-storage-before-click",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Vor jedem Klick im Banner lag `{name}` ({kind}, Domain `{domain}`, Partei `{party}`) auf dem Gerät. Ablauf `{expires}`, Wert wie eine Kennung aufgebaut `{idShaped}`.{databaseNoteDe}",
            recommendation: `Prüfen, ob für diesen Eintrag eine Einwilligung nötig ist. Wenn ja, ihn erst nach dem Klick auf die Zustimmung setzen. ${LEGAL_REVIEW_SENTENCE.de}`,
            title: "Vor jedem Klick wird etwas auf dem Gerät gespeichert",
        },
        en: {
            observation:
                "Before any click in the banner, `{name}` ({kind}, domain `{domain}`, party `{party}`) was on the device. Expires `{expires}`, value shaped like an identifier `{idShaped}`.{databaseNoteEn}",
            recommendation: `Check whether this entry needs consent. If it does, set it only after the click that gives consent. ${LEGAL_REVIEW_SENTENCE.en}`,
            title: "Something is stored on the device before any click",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: STEP.beforeClick,
};

export default storageBeforeClick;
