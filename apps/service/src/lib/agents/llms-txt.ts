/**
 * `/llms.txt`: a short Markdown index of the site for language models, in the order of the llms.txt convention (an H1 with the name, a
 * blockquote with a summary, then H2 sections that hold lists of links). Links are paths on the site, which resolve against the address the
 * file was fetched from; only the MCP endpoint is written out, because it is bound to one origin. The section about agents and the API is
 * left out while the MCP server is off, because the pages it links to do not exist then. No claim in it goes beyond what the pages say.
 */
import { MCP_PATH } from "../../../lunora/mcp/catalog";
import { SERVER_CARD_PATH } from "../../../lunora/mcp/server-card";
import { OPENAPI_PATH } from "../../../lunora/api/catalog";
import { AGENT_SECTION, INTEGRATION_SECTION, sectionLinked, SUPPORT_SECTION, TOPIC_SECTION } from "~/lib/sections";
import { blogPath } from "~/lib/blog/entries";
import type { BlogPostSummary } from "~/lib/blog/posts";
import type { SectionFlags } from "~/lib/site-flags";
import type { AgentAccess } from "./access";

/** `articles` are the published blog articles, each listed under the address of its language. `topicPagesLinked` is `TOPIC_PAGES_INDEXED=1`: the topic pages are listed only while they are linked and in the sitemap. */
export const buildLlmsTxt = (access: AgentAccess, topicPagesLinked = false, articles: ReadonlyArray<Pick<BlogPostSummary, "description" | "lang" | "slug" | "title">> = []): string => {
    const flags: SectionFlags = { agentAccess: access, topicPagesIndexed: topicPagesLinked };
    const lines = [
        "# Lanthari",
        "",
        "> Lanthari prüft eine Website von außen gegen deutsche Regeln (Cookie-Banner, Impressum und Datenschutz, Barrierefreiheit, Shop-Pflichten, Technik), hält den Verlauf fest und meldet, was sich seit der letzten Prüfung geändert hat. Beobachtung, keine Rechtsberatung.",
        "",
        "Die Seiten gibt es auf Deutsch und Englisch; jede Sprache hat eigene Adressen.",
        "",
        "## Prüfen",
        "",
        "- [Kostenlose Prüfung](/check): Eine Adresse prüfen, ohne Konto.",
        "- [Free check](/en/check): The same page in English.",
        "- [Beispielbericht](/example-report): So sieht ein Ergebnis aus. Die Daten darin sind erfunden.",
        "- [Example report](/en/example-report): The same page in English. The findings in it are in German.",
        ...(sectionLinked(TOPIC_SECTION, flags) ? TOPIC_SECTION.llms() : []),
        "- [Regelwerk](/ruleset-changes): Die Änderungen am Regelwerk.",
        ...INTEGRATION_SECTION.llms(),
        ...SUPPORT_SECTION.llms(),
    ];

    if (articles.length > 0) {
        lines.push("", "## Artikel", "", ...articles.map(({ description, lang, slug, title }) => `- [${title}](${blogPath(lang, slug)}): ${description}`));
    }

    if (sectionLinked(AGENT_SECTION, flags)) {
        lines.push(
            "",
            "## KI-Agenten und API",
            "",
            `MCP-Endpunkt (Streamable HTTP, Anmeldung per OAuth oder persönlichem Token): ${access.origin}${MCP_PATH}`,
            "",
            ...AGENT_SECTION.llms(),
            `- [OpenAPI-Datei](${OPENAPI_PATH}): Die maschinenlesbare Beschreibung der HTTP-API.`,
            `- [Server Card](${SERVER_CARD_PATH}): Beschreibung des MCP-Servers nach der Server-Card-Erweiterung des MCP (SEP-2127, dort als „Final“ geführt); das Repository der Erweiterung nennt sie noch experimentell, die Form kann sich ändern.`,
        );
    }

    return `${lines.join("\n")}\n`;
};
