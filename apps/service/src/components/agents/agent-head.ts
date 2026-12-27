import type { I18n } from "@lingui/core";
import { msg } from "@lingui/core/macro";

import { SERVICE_NAME, SITE_URL } from "~/brand";
import { agentMarkdownPath, agentPath } from "~/lib/agents/entries";
import type { AgentPage } from "~/lib/agents/entries";
import type { BlogLocale } from "~/lib/blog/posts";
import { alternateLinks, canonicalLink, pageMeta } from "~/lib/seo";

/** The title and description of each page, as messages so a test can read them in both languages. */
export const AGENT_HEAD = {
    agents: {
        description: msg`Wie ein Coding-Agent die Beobachtungen von Lanthari als Arbeitsauftrag liest, markiert und Prüfungen startet: verbinden, Werkzeuge, Rechte und Grenzen.`,
        title: msg`KI-Agenten und MCP-Server`,
    },
    api: {
        description: msg`Die HTTP-API von Lanthari für Pipelines und Skripte: Schlüssel, Routen, Fehler und die OpenAPI-Datei.`,
        title: msg`HTTP-API und OpenAPI-Datei`,
    },
} as const;

/**
 * The head of an agent page: title and description, canonical, both languages and `x-default`, the share tags, and for the agent page the
 * link to its Markdown twin. The canonical address is on `SITE_URL` like every public page; the connect commands in the body carry the origin the tokens are bound to.
 */
export const agentHead = ({ i18n, locale, page }: { i18n: I18n; locale: BlogLocale; page: AgentPage }) => {
    const path = agentPath(locale, page);

    return {
        links: [
            canonicalLink(path),
            ...alternateLinks({ de: agentPath("de", page), en: agentPath("en", page) }),
            ...(page === "agents" ? [{ href: `${SITE_URL}${agentMarkdownPath(locale)}`, rel: "alternate", type: "text/markdown" }] : []),
        ],
        meta: pageMeta({ description: i18n._(AGENT_HEAD[page].description), locale, path, title: `${i18n._(AGENT_HEAD[page].title)} | ${SERVICE_NAME}` }),
    };
};
