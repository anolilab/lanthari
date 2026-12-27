/**
 * The Markdown twin of the agent page (`/ki-agenten.md`, `/en/agents.md`): the same sections as the page, as plain text for an agent to fetch.
 * It is built from the page's own data (`agent-content.ts`), so the two cannot differ. It is not meant for search: `noindex`, and a canonical
 * link to the HTML page.
 */
import { setupI18n } from "@lingui/core";
import type { I18n } from "@lingui/core";

import { SITE_URL } from "~/brand";
import type { AgentAccess } from "~/lib/agents/access";
import { agentPath } from "~/lib/agents/entries";
import type { BlogLocale } from "~/lib/blog/posts";
import { dynamicActivate } from "~/lib/intl/client";
import { readSiteFlags } from "~/lib/read-site-flags";

import { agentPage } from "./agent-content";
import type { Block, PageContent } from "./agent-content";

const cell = (value: string): string => value.replaceAll("|", String.raw`\|`).replaceAll(/\s*\n\s*/gu, " ");

/** The two origins a link can be on: a page is on the site (`SITE_URL`), the endpoint and the files of the API are on the origin the tokens are bound to. */
export interface LinkOrigins {
    site: string;
    token: string;
}

const blockToMarkdown = (block: Block, origins: LinkOrigins): string => {
    switch (block.kind) {
        case "code": {
            return `\`\`\`${block.lang}\n${block.code}\n\`\`\``;
        }
        case "h3": {
            return `### ${block.text}`;
        }
        case "links": {
            return block.items.map((item) => `- [${item.label}](${origins[item.host === "token" ? "token" : "site"]}${item.path})${item.note === undefined ? "" : `: ${item.note}`}`).join("\n");
        }
        case "list": {
            return block.items.map((item) => `- ${item}`).join("\n");
        }
        case "p": {
            return block.text;
        }
        case "table": {
            return [`| ${block.head.map(cell).join(" | ")} |`, `| ${block.head.map(() => "---").join(" | ")} |`, ...block.rows.map((row) => `| ${row.map(cell).join(" | ")} |`)].join("\n");
        }
    }
};

/** The page as Markdown: the title, the intro as a quote, then each section with its blocks. `origins` makes the links absolute. */
export const toMarkdown = (page: PageContent, origins: LinkOrigins): string =>
    [
        `# ${page.title} ${page.dim}`,
        `> ${page.intro}`,
        ...page.sections.flatMap((section) => [`## ${section.title}`, ...section.blocks.map((block) => blockToMarkdown(block, origins))]),
    ].join("\n\n") + "\n";

/** 404 while the agent pages are off, else the Markdown with `noindex` and a canonical link to the HTML page. */
export const renderAgentMarkdown = (locale: BlogLocale, access: AgentAccess, i18n: I18n, paidPlansOnSale: boolean): Response => {
    if (!access.enabled) {
        return new Response("Not found", { headers: { "content-type": "text/plain; charset=utf-8" }, status: 404 });
    }

    return new Response(toMarkdown(agentPage({ i18n, locale, origin: access.origin, paidPlansOnSale }), { site: SITE_URL, token: access.origin }), {
        headers: {
            "cache-control": "public, max-age=300",
            "content-type": "text/markdown; charset=utf-8",
            link: `<${SITE_URL}${agentPath(locale)}>; rel="canonical"`,
            "x-robots-tag": "noindex",
        },
    });
};

/** The handler of the two Markdown routes: reads the flag and the origin, loads the language of the address, answers. */
export const serveAgentMarkdown = async (locale: BlogLocale): Promise<Response> => {
    const i18n = setupI18n();

    await dynamicActivate(i18n, locale);

    const { agentAccess, paidPlansOnSale } = await readSiteFlags();

    return renderAgentMarkdown(locale, agentAccess, i18n, paidPlansOnSale);
};
