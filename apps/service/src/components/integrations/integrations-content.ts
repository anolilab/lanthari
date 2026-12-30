/**
 * The guides of the integrations page as data: the public page draws all groups, the settings page only the assistants. Which channels, issue
 * trackers and plans exist is read from the code; a new channel kind without a guide is a type error here. The steps for the assistants were read
 * on the platforms' own pages on 2026-12-22. Words of another program's screen stay in English and in quotes, as they stand there.
 */
import type { I18n } from "@lingui/core";
import { msg } from "@lingui/core/macro";

import { OPENAPI_PATH } from "../../../lunora/api/catalog";
import type { ChannelKind } from "../../../lunora/lib/channel-url";
import { CHANNEL_KINDS } from "../../../lunora/lib/channel-url";
import type { IssueTarget } from "../../../lunora/lib/issue";
import { PLANS } from "../../../lunora/plans";
import { code } from "~/components/agents/agent-content";
import { PAID_PLANS_LATER_PUBLIC } from "~/components/paid-plans-text";
import { connectCommand, connectConfig } from "~/lib/agents/connect";
import { agentPath } from "~/lib/agents/entries";
import { actionsRecipe, SITE_ID_PLACEHOLDER } from "~/lib/api-recipes";
import type { BlogLocale } from "~/lib/blog/posts";
import type { AssistantId } from "~/lib/integrations/listings";
import { ASSISTANTS, LISTINGS } from "~/lib/integrations/listings";
import { joinNames } from "~/lib/intl/messages";

export interface GuideStep {
    /** What to copy at this step: an address, a command or a file. */
    code?: string;
    text: string;
}

export interface Guide {
    /** The guide's own address is `#guide-<id>`. */
    id: string;
    links?: ReadonlyArray<{ href: string; label: string }>;
    /** Where the directory of the assistant lists Lanthari, once it does. */
    listing?: string | undefined;
    name: string;
    note?: string;
    /** The first thing to ask the assistant. */
    prompt?: string;
    purpose: string;
    steps: readonly GuideStep[];
}

const SERVER_NAME = "lanthari";

/** The first question for an assistant: it reads the last result, starts nothing and changes nothing. */
export const firstPrompt = (i18n: I18n): string =>
    i18n._(msg`Lies mit Lanthari die letzte Prüfung meiner Website und fasse die offenen Beobachtungen nach Gewicht zusammen. Starte keine neue Prüfung und ändere keinen Status.`);

/** The version of the plugin bundle under `apps/service/public/downloads`; the build script and the plugin test keep it in step with the manifests. */
export const PLUGIN_BUNDLE_VERSION = "1.0.0";

export interface AssistantPrompt {
    id: string;
    prompt: string;
    title: string;
}

/** Ready-made questions for an assistant connected to Lanthari, in the reader's language. */
export const assistantPrompts = (i18n: I18n): AssistantPrompt[] => [
    {
        id: "work-plan",
        prompt: i18n._(msg`Lies mit Lanthari die letzte Prüfung meiner Website und erstelle mir daraus einen geordneten Arbeitsplan. Sortiere nach Gewicht, nenne zu jeder Gruppe die Seiten und wie ich die Änderung prüfe. Starte keine neue Prüfung und ändere keinen Status.`),
        title: i18n._(msg`Arbeitsplan aus der letzten Prüfung`),
    },
    {
        id: "open-findings",
        prompt: i18n._(msg`Liste die offenen Beobachtungen meiner Website mit hohem und mittlerem Gewicht auf, jeweils mit Seite und kurzer Erklärung. Ändere nichts.`),
        title: i18n._(msg`Offene Beobachtungen auflisten`),
    },
    {
        id: "explain-finding",
        prompt: i18n._(msg`Erkläre mir eine offene Beobachtung meiner Website im Einzelnen: was gemessen wurde, auf welcher Seite sie liegt und welchen Vorschlag zum Beheben der Bericht nennt. Ändere keinen Status.`),
        title: i18n._(msg`Eine Beobachtung erklären lassen`),
    },
    {
        id: "compare-checks",
        prompt: i18n._(msg`Vergleiche die letzten beiden Prüfungen meiner Website und sage mir, was neu ist, was behoben wurde und was gleich geblieben ist.`),
        title: i18n._(msg`Die letzten Prüfungen vergleichen`),
    },
    {
        id: "recheck",
        prompt: i18n._(msg`Starte eine neue Prüfung meiner Website und fasse danach zusammen, was sich gegenüber der letzten Prüfung geändert hat. Frag vorher, ob ich die Prüfung starten möchte.`),
        title: i18n._(msg`Neu prüfen und den Unterschied erklären`),
    },
];

/** How to install the local plugin bundle; no install command is guessed beyond what the plugin's own README says. */
export const bundleSteps = (i18n: I18n): GuideStep[] => [
    { text: i18n._(msg`Lade die Zip-Datei herunter und entpacke sie. Der Ordner heißt Lanthari und enthält die Plugin-Dateien und die Anleitung zum Arbeitsplan.`) },
    { text: i18n._(msg`Füge den Ordner in deinem Assistenten als lokales Plugin hinzu, wenn er lokale Plugins lädt, zum Beispiel in Claude Code. Alternativ kopierst du die Anleitung aus der SKILL-Datei in einen Assistenten, der nur Skills kennt.`) },
    { text: i18n._(msg`Verbinde den Assistenten mit dem MCP-Server, wie oben für deinen Assistenten beschrieben. Das Plugin liest die Ergebnisse über diesen Server und startet ohne deine Aufforderung keine Prüfung.`) },
];

export const BUNDLE_FILES = {
    manifest: "/downloads/lanthari-plugin.json",
    skill: "/downloads/lanthari-work-plan-SKILL.md",
    zip: (): string => `/downloads/lanthari-plugin-${PLUGIN_BUNDLE_VERSION}.zip`,
} as const;

/** `endpoint` is the address of the MCP server the tokens are bound to. */
export const assistantGuides = (i18n: I18n, endpoint: string): Guide[] => {
    const signIn = i18n._(msg`Melde dich bei Lanthari an, wähle die Organisation und stimme zu.`);
    const enterAddress = i18n._(msg`Trage als Namen „Lanthari“ ein und als Adresse des Servers:`);
    const authCommand = code(`/mcp auth ${SERVER_NAME}`);
    const mcpCommand = code("/mcp");
    const mcpsCommand = code("/mcps");
    const at = code("@");
    const cursorFile = code("~/.cursor/mcp.json");

    const guides: Record<AssistantId, Omit<Guide, "id" | "listing" | "prompt">> = {
        chatgpt: {
            name: i18n._(msg`ChatGPT, mit Codex`),
            note: i18n._(msg`Ob du in ChatGPT eigene Server hinzufügen darfst, legen dein Konto und dein Workspace dort fest.`),
            purpose: i18n._(msg`Ergebnisse im Chat lesen und besprechen, oder mit Codex im Code beheben.`),
            steps: [
                { text: i18n._(msg`Öffne chatgpt.com/plugins, klicke auf das Plus und wähle „Add custom MCP server“.`) },
                { code: endpoint, text: enterAddress },
                { text: i18n._(msg`Bestätige den Hinweis und wähle „Create as a plugin“.`) },
                { text: signIn },
                { text: i18n._(msg`Beginne einen neuen Chat, tippe ${at} und wähle Lanthari.`) },
                { code: `codex mcp add ${SERVER_NAME} --url ${endpoint}\ncodex mcp login ${SERVER_NAME}`, text: i18n._(msg`Für Codex im Terminal genügen stattdessen diese zwei Befehle:`) },
            ],
        },
        claude: {
            name: "Claude",
            note: i18n._(msg`In einer Organisation mit Team- oder Enterprise-Plan von Claude fügt ein Owner den Connector hinzu, danach verbindet sich jede Person selbst.`),
            purpose: i18n._(msg`Im Web, in der Desktop-App, auf dem Telefon und in Claude Code.`),
            steps: [
                { text: i18n._(msg`Öffne claude.ai/customize/connectors und wähle „Add“, dann „Add custom connector“.`) },
                { code: endpoint, text: enterAddress },
                { text: signIn },
                { code: connectCommand(SERVER_NAME, endpoint), text: i18n._(msg`Für Claude Code im Terminal genügt stattdessen dieser Befehl. Die Anmeldung startest du danach in Claude Code mit ${mcpCommand}.`) },
            ],
        },
        cursor: {
            name: "Cursor",
            purpose: i18n._(msg`Beobachtungen im Editor lesen und gleich im Code beheben.`),
            steps: [
                { code: JSON.stringify({ mcpServers: { [SERVER_NAME]: { url: endpoint } } }, undefined, 2), text: i18n._(msg`Trage den Server in ${cursorFile} ein, oder für ein einzelnes Projekt in dessen Ordner .cursor:`) },
                { text: i18n._(msg`Öffne in Cursor „Customize“ und starte dort bei Lanthari die Anmeldung.`) },
                { text: signIn },
            ],
        },
        gemini: {
            name: i18n._(msg`Gemini CLI und Antigravity CLI`),
            note: i18n._(msg`Persönliche Google-Konten nutzen seit dem 18. Juni 2026 die Antigravity CLI. Gemini CLI läuft noch mit einem API-Schlüssel oder einer Lizenz für Unternehmen.`),
            purpose: i18n._(msg`Beobachtungen im Terminal lesen und im Code beheben.`),
            steps: [
                { code: `agy mcp add ${SERVER_NAME} ${endpoint}`, text: i18n._(msg`Antigravity CLI: Füge den Server hinzu.`) },
                { text: i18n._(msg`Öffne in der Antigravity CLI ${mcpCommand}, wähle Lanthari und dann „Authenticate“.`) },
                { code: `gemini mcp add --transport http ${SERVER_NAME} ${endpoint}`, text: i18n._(msg`Gemini CLI: Füge den Server stattdessen so hinzu und starte die Anmeldung in Gemini CLI mit ${authCommand}.`) },
                { text: signIn },
            ],
        },
        "grok-bot": {
            name: "Grok Bot",
            purpose: i18n._(msg`Ergebnisse im Chat lesen und zusammenfassen lassen.`),
            steps: [
                { text: i18n._(msg`Öffne in der Desktop-App „Connect apps“, wähle ganz unten „Add a custom connector“ und als Typ „Remote HTTPS“.`) },
                { code: endpoint, text: enterAddress },
                { text: i18n._(msg`Speichere mit „Add plugin“.`) },
                { text: signIn },
            ],
        },
        "grok-build": {
            name: "Grok Build",
            purpose: i18n._(msg`Beobachtungen im Terminal lesen und im Code beheben.`),
            steps: [
                { code: `grok mcp add --transport http ${SERVER_NAME} ${endpoint}`, text: i18n._(msg`Füge den Server im Terminal hinzu:`) },
                { text: i18n._(msg`Beim ersten Aufruf öffnet sich der Browser. Du kannst die Anmeldung auch unter ${mcpsCommand} mit der Taste i starten.`) },
                { text: signIn },
            ],
        },
        other: {
            name: i18n._(msg`Ein anderes Programm mit MCP`),
            purpose: i18n._(msg`Jeder MCP-Client, der Streamable HTTP und die Anmeldung mit OAuth beherrscht.`),
            steps: [
                { code: endpoint, text: i18n._(msg`Trage diese Adresse als entfernten MCP-Server ein:`) },
                { code: connectConfig(SERVER_NAME, endpoint), text: i18n._(msg`Liest das Programm eine Konfigurationsdatei, sieht der Eintrag meist so aus:`) },
                { text: i18n._(msg`Das Programm registriert sich selbst und öffnet den Browser. Eine Client-ID brauchst du nicht.`) },
                { text: signIn },
            ],
        },
    };

    return ASSISTANTS.map((id) => ({ ...guides[id], id, listing: LISTINGS[id], prompt: firstPrompt(i18n) }));
};

/** E-mail, then a guide for every kind of channel the code has. */
export const alertGuides = (i18n: I18n): Guide[] => {
    const settings = i18n._(msg`Einstellungen → Benachrichtigungen`);
    const channel = (name: string, address: GuideStep, field: string): Omit<Guide, "id" | "purpose"> => ({
        name,
        steps: [
            address,
            { text: i18n._(msg`Öffne ${settings}, wähle unter „Neuer Kanal“ das Ziel „${name}“ und trage ${field} ein.`) },
            { text: i18n._(msg`Wähle, ob der Kanal für alle Websites gilt oder für eine, und füge ihn hinzu.`) },
            { text: i18n._(msg`Klicke auf „Test senden“ und sieh nach, ob die Nachricht ankommt.`) },
        ],
    });
    const url = i18n._(msg`die Adresse`);
    const chat = i18n._(msg`Neue Beobachtungen und fehlgeschlagene Prüfungen als Nachricht in einem Kanal.`);
    const kinds: Record<ChannelKind, Omit<Guide, "id">> = {
        discord: { ...channel("Discord", { text: i18n._(msg`Lege in Discord in den Einstellungen des Kanals unter „Integrationen“ einen Webhook an und kopiere seine Adresse.`) }, url), purpose: chat },
        googlechat: { ...channel("Google Chat", { text: i18n._(msg`Lege in Google Chat im Space unter „Apps und Integrationen“ einen Webhook an und kopiere seine Adresse.`) }, url), purpose: chat },
        slack: { ...channel("Slack", { text: i18n._(msg`Lege in deiner Slack-App unter „Incoming Webhooks“ einen Webhook an und kopiere seine Adresse.`) }, url), purpose: chat },
        teams: { ...channel("Microsoft Teams", { text: i18n._(msg`Lege in Teams einen Workflow mit dem Auslöser „Beim Empfang einer Teams-Webhookanforderung“ an und kopiere seine Adresse.`) }, url), purpose: chat },
        telegram: {
            ...channel("Telegram", { text: i18n._(msg`Lege bei @BotFather einen Bot an, kopiere seinen Token und nimm den Bot in den Chat oder Kanal auf.`) }, i18n._(msg`den Token und die Chat-ID`)),
            purpose: chat,
        },
        webhook: {
            ...channel(i18n._(msg`Eigener Webhook (signiert)`), { text: i18n._(msg`Stelle auf deinem Server eine https-Adresse bereit, die JSON per POST annimmt.`) }, url),
            note: i18n._(msg`Beim Anlegen zeigt dir Lanthari einmal ein Geheimnis. Damit prüfst du die Signatur im Header ${code("X-Lanthari-Signature")}.`),
            purpose: i18n._(msg`Meldungen als signiertes JSON an dein eigenes System.`),
        },
    };

    return [
        {
            id: "email",
            name: i18n._(msg`E-Mail`),
            purpose: i18n._(msg`Neue Beobachtungen nach einer Prüfung an eine oder mehrere Adressen.`),
            steps: [
                { text: i18n._(msg`Öffne die Einstellungen der Website.`) },
                { text: i18n._(msg`Trage unter „Empfänger der Meldungen“ die Adressen ein, mehrere mit Komma getrennt.`) },
                { text: i18n._(msg`Wähle, ab welchem Schweregrad eine Mail kommt, und speichere.`) },
            ],
        },
        ...CHANNEL_KINDS.map((id) => ({ ...kinds[id], id })),
    ];
};

export interface DevelopmentContext {
    /** Whether the page with the API reference exists. */
    agents: boolean;
    i18n: I18n;
    locale: BlogLocale;
    /** The origin the API answers on. */
    origin: string;
}

export const developmentGuides = ({ agents, i18n, locale, origin }: DevelopmentContext): Guide[] => {
    const settings = i18n._(msg`Einstellungen → Programme`);
    const secret = code("LANTHARI_API_KEY");
    const siteId = code(SITE_ID_PLACEHOLDER);
    const tracker = (name: string, example: string, open: string): Omit<Guide, "id"> => ({
        name,
        purpose: i18n._(msg`Eine Beobachtung als ausgefüllte Aufgabe öffnen.`),
        steps: [
            { text: i18n._(msg`Trage in den Einstellungen der Website unter „Ziel für Aufgaben“ das Projekt ein, zum Beispiel ${code(example)}.`) },
            { text: i18n._(msg`Klicke bei einer Beobachtung auf „Als Aufgabe“ und wähle „${open}“.`) },
            { text: i18n._(msg`Lies die ausgefüllte Aufgabe und sende sie bei ${name} selbst ab. Lanthari sendet nichts und braucht keinen Zugriff auf dein Projekt.`) },
        ],
    });
    const trackers: Record<IssueTarget["kind"], Omit<Guide, "id">> = {
        github: tracker("GitHub", "owner/repository", i18n._(msg`In GitHub öffnen`)),
        gitlab: tracker("GitLab", "https://gitlab.com/gruppe/projekt", i18n._(msg`In GitLab öffnen`)),
    };

    return [
        {
            id: "api",
            ...(agents
                ? {
                      links: [
                          { href: agentPath(locale, "api"), label: i18n._(msg`API-Referenz`) },
                          { href: `${origin}${OPENAPI_PATH}`, label: i18n._(msg`OpenAPI-Datei`) },
                      ],
                  }
                : {}),
            name: i18n._(msg`HTTP-API`),
            purpose: i18n._(msg`Websites, Prüfungen und Beobachtungen aus einem Skript lesen und Prüfungen starten.`),
            steps: [
                { text: i18n._(msg`Lege unter ${settings} einen Schlüssel für die Organisation an. Er wird einmal angezeigt.`) },
                { code: `curl -H "Authorization: Bearer $LANTHARI_API_KEY" ${origin}/api/v1/sites`, text: i18n._(msg`Rufe damit die Liste deiner Websites ab:`) },
            ],
        },
        {
            id: "ci",
            name: i18n._(msg`CI mit GitHub Actions`),
            purpose: i18n._(msg`Nach dem Deployment prüfen und den Job bei einer neuen Beobachtung mit hohem Gewicht fehlschlagen lassen.`),
            steps: [
                { text: i18n._(msg`Lege unter ${settings} einen Schlüssel an, der Prüfungen starten darf, und speichere ihn im Repository als Secret ${secret}.`) },
                { code: actionsRecipe(origin), text: i18n._(msg`Lege diesen Workflow an und ersetze ${siteId} durch die id deiner Website aus der API:`) },
            ],
        },
        ...Object.entries(trackers).map(([id, guide]) => ({ ...guide, id })),
    ];
};

/** Which plans have a feature, and that they cannot be bought yet while that is so (`PAID_PLANS_ENABLED`). */
export const planNote = (i18n: I18n, feature: "alerts" | "api", onSale: boolean): string => {
    const plans = joinNames(
        i18n,
        PLANS.filter((plan) => plan.limits[feature]).map((plan) => plan.name),
    );
    const text = feature === "alerts" ? i18n._(msg`Alarme gibt es in ${plans}.`) : i18n._(msg`Die HTTP-API und die Prüfung aus der CI gibt es in ${plans}.`);

    return onSale ? text : `${text} ${i18n._(PAID_PLANS_LATER_PUBLIC)}`;
};

/** The questions at the end of the page, as the FAQ sheet takes them. */
export const INTEGRATION_QUESTIONS = [
    {
        answer: [
            msg`Er arbeitet für eine Organisation und darf dort höchstens, was du selbst darfst. Bei der Anmeldung siehst du, ob das Programm nur lesen oder auch schreiben will. Verbindet ein Betrachter einen Assistenten, liest dieser nur.`,
        ],
        question: msg`Welche Rechte hat ein Assistent?`,
    },
    {
        answer: [
            msg`Er kann keine Beobachtung ignorieren oder als Fehlalarm markieren und keinen Status setzen, wenn eine rechtliche Prüfung nötig ist. Das entscheidet eine Person in der App.`,
            msg`An Abrechnung, Mitglieder und Einstellungen kommt er nicht heran, und er ändert deine Website nicht: Den Code änderst du, oder ein Programm, dem du das selbst erlaubst.`,
        ],
        question: msg`Was kann ein Assistent nicht?`,
    },
    {
        answer: [msg`Einen Status setzen überschreibt den bisherigen, und eine Prüfung zählt zum Kontingent des Monats. Beide Werkzeuge sind deshalb so gekennzeichnet, dass ein Assistent vorher fragen kann. Ob er fragt, entscheidet das Programm.`],
        question: msg`Warum fragt der Assistent vor manchen Schritten nach?`,
    },
    {
        answer: [msg`Öffne Einstellungen → Konto und widerrufe das Programm unter „Verbundene Programme“. Der Zugang endet sofort. Entferne die Verbindung danach auch im Assistenten.`],
        question: msg`Wie widerrufe ich den Zugang?`,
    },
    {
        answer: [
            msg`Was der Assistent abruft, geht an seinen Anbieter: Namen und Adressen deiner Websites, Seitenadressen, Beobachtungen mit Fundstellen und kurzen Ausschnitten aus dem Quelltext, Stand und Zahlen der Prüfungen sowie die Kennungen deiner Organisation und deines Kontos. Notizen, die Personen zu Beobachtungen geschrieben haben, sind nicht dabei. Mehr steht in der Datenschutzerklärung.`,
        ],
        question: msg`Was wird an den Anbieter des Assistenten gesendet?`,
    },
    {
        answer: [
            msg`Für das Plugin und die Skill-Datei nicht. Sie lesen die Ergebnisse trotzdem über den gehosteten MCP-Server oder die API und brauchen dafür einen Zugang mit Token, der sich mit deinem Konto verbindet.`,
        ],
        question: msg`Brauche ich einen Server, um das Plugin zu nutzen?`,
    },
] as const;
