/** The text of the support page, in the shape of the agent pages (`~/components/agents/agent-content`), so it is drawn by the same view. */
import type { I18n } from "@lingui/core";
import { msg } from "@lingui/core/macro";

import { OPERATOR_EMAIL, SERVICE_NAME } from "~/brand";
import type { PageContent } from "~/components/agents/agent-content";
import type { BlogLocale } from "~/lib/blog/posts";
import { alternateLinks, canonicalLink, pageMeta } from "~/lib/seo";
import { supportPath } from "~/lib/support/entries";

export const supportPage = (i18n: I18n): PageContent => {
    const programs = i18n._(msg`Einstellungen → Konto, „Verbundene Programme“`);
    const tokens = i18n._(msg`Einstellungen → Programme`);

    return {
        dim: i18n._(msg`So erreichst du uns.`),
        intro: i18n._(msg`Schreib uns, wenn etwas nicht geht, wenn du eine Beobachtung nicht nachvollziehen kannst oder wenn du Hilfe mit einem KI-Assistenten brauchst.`),
        sections: [
            {
                blocks: [
                    { items: [{ label: OPERATOR_EMAIL, note: i18n._(msg`Auf Deutsch oder Englisch.`), path: `mailto:${OPERATOR_EMAIL}` }], kind: "links" },
                    { kind: "p", text: i18n._(msg`Damit wir gleich nachsehen können, schreib dazu:`) },
                    {
                        items: [
                            i18n._(msg`Die Adresse der Website, um die es geht.`),
                            i18n._(msg`Was du getan hast, was passiert ist und wann.`),
                            i18n._(msg`Bei einer Beobachtung: ihren Titel und die Seite, auf der sie steht.`),
                            i18n._(msg`Bei einem KI-Assistenten: welcher es ist und der Wortlaut der Fehlermeldung.`),
                        ],
                        kind: "list",
                    },
                    { kind: "p", text: i18n._(msg`Schick keine Passwörter, keine Tokens und keine API-Schlüssel mit. Wir fragen nie danach.`) },
                ],
                id: "contact",
                title: i18n._(msg`Schreib uns`),
            },
            {
                blocks: [
                    {
                        items: [
                            i18n._(msg`Hast du ihn mit Anmeldung im Browser verbunden, öffne ${programs} und widerrufe das Programm dort.`),
                            i18n._(msg`Nutzt er einen persönlichen Token, widerrufe den Token unter ${tokens}.`),
                            i18n._(msg`Entferne die Verbindung danach auch in den Einstellungen des Assistenten.`),
                        ],
                        kind: "list",
                    },
                    { kind: "p", text: i18n._(msg`Der Zugang endet sofort: Der Server prüft ihn bei jeder Anfrage. Was der Assistent vorher gelesen hat, liegt bei seinem Anbieter; dafür gelten dessen Regeln.`) },
                    { kind: "p", text: i18n._(msg`Kommst du nicht mehr in dein Konto, schreib uns von der E-Mail-Adresse deines Kontos.`) },
                ],
                id: "disconnect",
                title: i18n._(msg`Einen KI-Assistenten trennen`),
            },
            {
                blocks: [{ kind: "p", text: i18n._(msg`${SERVICE_NAME} beobachtet und gibt keine Rechtsberatung. Ob eine Beobachtung für dich rechtlich ein Problem ist, klärst du mit einer Anwältin oder einem Anwalt.`) }],
                id: "legal",
                title: i18n._(msg`Was wir nicht beantworten`),
            },
            {
                blocks: [
                    {
                        items: [
                            { label: i18n._(msg`Sicherheitslücke melden`), path: "/security" },
                            { label: i18n._(msg`Prüfbedingungen`), note: i18n._(msg`Wie die Prüfung eine Website liest und wie du sie aussperrst.`), path: "/scanning-terms" },
                            { label: i18n._(msg`Datenschutzerklärung`), path: "/privacy" },
                        ],
                        kind: "links",
                    },
                ],
                id: "more",
                title: i18n._(msg`Mehr dazu`),
            },
        ],
        tag: i18n._(msg`Hilfe`),
        title: i18n._(msg`Fragen und Probleme.`),
    };
};

/** The head of the support page: its own address in each language, both listed for search. */
export const supportHead = (i18n: I18n, locale: BlogLocale) => {
    const path = supportPath(locale);

    return {
        links: [canonicalLink(path), ...alternateLinks({ de: supportPath("de"), en: supportPath("en") })],
        meta: pageMeta({
            description: i18n._(msg`So erreichst du Lanthari, was in eine Nachricht gehört und wie du einen KI-Assistenten wieder trennst.`),
            locale,
            path,
            title: `${i18n._(msg`Hilfe`)} | ${SERVICE_NAME}`,
        }),
    };
};
