import { readFileSync } from "node:fs";

import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { createElement } from "react";
import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { agentHead, AGENT_HEAD } from "../../src/components/agents/agent-head";
import { agentPage, apiPlanNames } from "../../src/components/agents/agent-content";
import type { PageContent } from "../../src/components/agents/agent-content";
import { renderAgentMarkdown, toMarkdown } from "../../src/components/agents/agent-markdown";
import { gateAgentPage } from "../../src/components/agents/agent-route";
import { apiPage } from "../../src/components/agents/api-content";
import { ContentPage } from "../../src/components/agents/agent-view";
import { Channels } from "../../src/components/landing/channels";
import { SITE_URL } from "../../src/brand";
import type { AgentAccess } from "../../src/lib/agents/access";
import { agentMarkdownPath, agentPath, agentSitemapEntries, agentTwinPath, localeOfAgentPath } from "../../src/lib/agents/entries";
import { buildLlmsTxt } from "../../src/lib/agents/llms-txt";
import type { BlogLocale } from "../../src/lib/blog/posts";
import getLocaleFromRequest from "../../src/lib/intl/server";
import { buildSitemap } from "../../src/lib/sitemap";
import { topicSitemapEntries } from "../../src/lib/topics/entries";
import { messages as english } from "../../src/locales/en/messages.po";
import { ConsentManagerProvider } from "../../src/providers/consent-provider";
import { API_CATALOG_PATH, apiCatalog, OPENAPI_PATH } from "../../lunora/api/catalog";
import { openApiDocument } from "../../lunora/api/openapi";
import { API_ROUTES } from "../../lunora/lib/permissions";
import { MCP_SCOPES, MCP_TOOLS, mcpResource } from "../../lunora/mcp/catalog";
import { SERVER_CARD_PATH, serverCard } from "../../lunora/mcp/server-card";
import { buildTools } from "../../lunora/mcp/tools";
import { PLANS } from "../../lunora/plans";
import { COMPARED_TOOLS } from "./compared-tools";

/** The agent pages, the API reference, their Markdown twin, `/llms.txt`, and what depends on the MCP flag. */

const LOCALES: readonly BlogLocale[] = ["de", "en"];
const i18nOf = { de: setupI18n({ locale: "de", messages: { de: {} } }), en: setupI18n({ locale: "en", messages: { en: english } }) };
const ON: AgentAccess = { enabled: true, origin: "https://app.example" };
const OFF: AgentAccess = { enabled: false, origin: "" };
const ENV = { BETTER_AUTH_URL: ON.origin, MCP_ENABLED: "1" };

const content = (page: "agents" | "api", locale: BlogLocale): PageContent => (page === "api" ? apiPage : agentPage)({ i18n: i18nOf[locale], locale, origin: ON.origin, paidPlansOnSale: true });

const textOf = (page: PageContent): string =>
    [
        page.tag,
        page.title,
        page.dim,
        page.intro,
        ...page.sections.flatMap((section) => [
            section.title,
            ...section.blocks.flatMap((block) => {
                switch (block.kind) {
                    case "code": {
                        return [block.code];
                    }
                    case "h3": {
                        return [block.text];
                    }
                    case "links": {
                        return block.items.flatMap((item) => [item.label, item.note ?? ""]);
                    }
                    case "list": {
                        return [...block.items];
                    }
                    case "p": {
                        return [block.text];
                    }
                    case "table": {
                        return [...block.head, ...block.rows.flat()];
                    }
                }
            }),
        ]),
    ].join("\n");

/** Renders sheets in a router whose root route has a loader, as the app's root has: `agents` is what the flag says. */
const render = async (node: ReactNode, locale: BlogLocale, agents?: AgentAccess): Promise<string> => {
    const root = createRootRoute({ component: () => node, ...(agents === undefined ? {} : { loader: () => ({ agentAccess: agents }) }) });
    const router = createRouter({
        history: createMemoryHistory({ initialEntries: ["/"] }),
        routeTree: root.addChildren([createRoute({ getParentRoute: () => root, path: "/" })]),
    });

    await router.load();

    return renderToString(createElement(I18nProvider, { i18n: i18nOf[locale] }, createElement(ConsentManagerProvider, undefined, createElement(RouterProvider, { router }))));
};

const decode = (html: string): string =>
    html
        .replaceAll(/<[^>]*>/gu, " ")
        .replaceAll("&#x27;", "'")
        .replaceAll("&quot;", '"')
        .replaceAll("&amp;", "&")
        .replaceAll(/\s+/gu, " ");

describe("the tool table of the agent page", () => {
    const registered = buildTools({ forShard: () => ({}) } as unknown as Parameters<typeof buildTools>[0], {
        organizationId: "org_1",
        role: "owner",
        scopes: new Set(["lanthari:read", "lanthari:write"]),
        userId: "user_1",
    }).map((tool) => tool.definition.name);

    for (const locale of LOCALES) {
        it(`lists exactly the tools the server registers, in ${locale}`, () => {
            const tools = content("agents", locale).sections.find((section) => section.id === "tools");
            const table = tools?.blocks.find((block) => block.kind === "table");

            expect(table?.kind === "table" ? table.rows.map((row) => row[0]?.replaceAll("`", "")) : undefined).toStrictEqual(registered);
        });

        it(`writes the scope each tool needs and its arguments from the catalog, in ${locale}`, () => {
            const table = content("agents", locale).sections.find((section) => section.id === "tools")?.blocks.find((block) => block.kind === "table");

            expect(table?.kind === "table" ? table.rows : []).toStrictEqual(
                MCP_TOOLS.map((tool) => [`\`${tool.name}\``, `\`${tool.scope === "read" ? "lanthari:read" : "lanthari:write"}\``, tool.input === "" ? "–" : tool.input, tool.summary[locale]]),
            );
        });
    }
});

describe("who may use it", () => {
    it("takes the plan names of the API from the plan catalog, in both languages", () => {
        const withApi = PLANS.filter((plan) => plan.limits.api).map((plan) => plan.name);
        const withoutApi = PLANS.filter((plan) => !plan.limits.api).map((plan) => plan.name);

        expect(withApi.length).toBeGreaterThan(0);

        for (const locale of LOCALES) {
            const names = apiPlanNames(i18nOf[locale]);

            for (const name of withApi) {
                expect(names).toContain(name);
            }

            for (const name of withoutApi) {
                expect(names).not.toContain(name);
            }

            for (const page of ["agents", "api"] as const) {
                expect(textOf(content(page, locale))).toContain(names);
            }
        }
    });

    it("says the MCP server is on every plan, and says once who makes the tokens, apart from the API's plans", () => {
        expect(textOf(content("agents", "de"))).toContain("Den MCP-Server gibt es in jedem Tarif");
        expect(textOf(content("agents", "en"))).toContain("The MCP server is available on every plan");
        expect(textOf(content("agents", "de")).match(/Inhaber und Admins legen den Token/gu)).toHaveLength(1);
        expect(textOf(content("agents", "en")).match(/Owners and admins make the token/gu)).toHaveLength(1);
    });

    it("says on the landing tile's sentence that the MCP server is for any organisation, and not 'in Pro und Agency' for it", async () => {
        const german = decode(await render(createElement(Channels), "de", ON));
        const englishText = decode(await render(createElement(Channels), "en", ON));
        const names = apiPlanNames(i18nOf.de);

        expect(german).toContain(`gibt es in ${names}`);
        expect(german).toContain("Den MCP-Server für KI-Agenten kann jede Organisation nutzen, in jedem Tarif.");
        expect(englishText).toContain("Any organisation can use the MCP server for AI agents, on any plan.");

        for (const sentence of german.split(/(?<=\.) /u).filter((entry) => entry.includes("MCP-Server"))) {
            expect(sentence).not.toMatch(/Pro|Agency/u);
        }
    });
});

describe("the landing tile", () => {
    it("links to the page of the visitor's language while the MCP server is on", async () => {
        const german = await render(createElement(Channels), "de", ON);
        const englishHtml = await render(createElement(Channels), "en", ON);

        expect(german).toContain('href="/ki-agenten"');
        expect(decode(german)).toContain("KI-Agenten (MCP)");
        expect(englishHtml).toContain('href="/en/agents"');
        expect(decode(englishHtml)).toContain("AI agents (MCP)");
    });

    it("is left out, with the sentence about it, while the MCP server is off or the flag is not known", async () => {
        for (const agents of [OFF, undefined]) {
            const html = await render(createElement(Channels), "de", agents);

            expect(html).not.toContain("ki-agenten");
            expect(decode(html)).not.toContain("KI-Agenten");
            expect(decode(html)).not.toContain("MCP");
        }
    });
});

describe("the addresses and the sitemap", () => {
    it("gives each language its own address for the page, the API reference and the Markdown twin", () => {
        expect(agentPath("de")).toBe("/ki-agenten");
        expect(agentPath("en")).toBe("/en/agents");
        expect(agentPath("de", "api")).toBe("/ki-agenten/api");
        expect(agentPath("en", "api")).toBe("/en/agents/api");
        expect(agentMarkdownPath("de")).toBe("/ki-agenten.md");
        expect(agentMarkdownPath("en")).toBe("/en/agents.md");
        expect(agentPath("de", "api").startsWith("/api/")).toBe(false);
    });

    it("reads the language from the address, the Markdown twin and the reference included, and leaves look-alikes alone", () => {
        for (const path of ["/ki-agenten", "/ki-agenten/api", "/ki-agenten.md"]) {
            expect(localeOfAgentPath(path)).toBe("de");
        }

        for (const path of ["/en/agents", "/en/agents/api", "/en/agents.md"]) {
            expect(localeOfAgentPath(path)).toBe("en");
        }

        for (const path of ["/agentsx", "/ki-agenten-x", "/blog/agents", "/api/v1/agents"]) {
            expect(localeOfAgentPath(path)).toBeUndefined();
        }

        const request = (path: string): Request => new Request(`${SITE_URL}${path}`, { headers: { "accept-language": "de", cookie: "locale=de" } });

        expect(getLocaleFromRequest(request("/en/agents/api"))).toBe("en");
        expect(getLocaleFromRequest(request("/en/agents.md"))).toBe("en");
    });

    it("maps every page to its twin in the other language", () => {
        expect(agentTwinPath("/ki-agenten", "en")).toBe("/en/agents");
        expect(agentTwinPath("/en/agents/api", "de")).toBe("/ki-agenten/api");
        expect(agentTwinPath("/en/agents.md", "de")).toBe("/ki-agenten.md");
        expect(agentTwinPath("/check", "en")).toBeUndefined();
    });

    it("lists both pages and both API references in the sitemap while the MCP server is on, and nothing while it is off", () => {
        const xml = buildSitemap(SITE_URL, agentSitemapEntries(true));

        for (const locale of LOCALES) {
            expect(xml).toContain(`<loc>${SITE_URL}${agentPath(locale)}</loc>`);
            expect(xml).toContain(`<loc>${SITE_URL}${agentPath(locale, "api")}</loc>`);
        }

        expect(xml).not.toContain(".md<");
        expect(agentSitemapEntries(true)).toHaveLength(4);
        expect(agentSitemapEntries(false)).toStrictEqual([]);
    });

    it("is part of the sitemap route, through the list of public sections, and reads the flag there", () => {
        const route = readFileSync(new URL("../../src/routes/sitemap[.]xml.tsx", import.meta.url), "utf8");

        expect(route).toContain("publicSitemapEntries(");
        expect(route).toContain("readSiteFlags()");
    });
});

describe("the head of each page", () => {
    const heads = LOCALES.flatMap((locale) => (["agents", "api"] as const).map((page) => ({ head: agentHead({ i18n: i18nOf[locale], locale, page }), locale, page })));

    it("has a canonical link at the page's own address", () => {
        for (const { head, locale, page } of heads) {
            expect(head.links).toContainEqual({ href: `${SITE_URL}${agentPath(locale, page)}`, rel: "canonical" });
        }
    });

    it("names German, English and x-default, with x-default on the German address", () => {
        for (const { head, page } of heads) {
            expect(head.links.filter((link) => link.rel === "alternate" && "hrefLang" in link)).toStrictEqual([
                { href: `${SITE_URL}${agentPath("de", page)}`, hrefLang: "de", rel: "alternate" },
                { href: `${SITE_URL}${agentPath("en", page)}`, hrefLang: "en", rel: "alternate" },
                { href: `${SITE_URL}${agentPath("de", page)}`, hrefLang: "x-default", rel: "alternate" },
            ]);
        }
    });

    it("points the agent page at its Markdown twin, and the API reference at none", () => {
        for (const { head, locale, page } of heads) {
            const twin = head.links.filter((link) => "type" in link && link.type === "text/markdown");

            expect(twin).toStrictEqual(page === "agents" ? [{ href: `${SITE_URL}${agentMarkdownPath(locale)}`, rel: "alternate", type: "text/markdown" }] : []);
        }
    });

    it("has a title and a description in the page's language, and promises nothing", () => {
        for (const { head, locale, page } of heads) {
            const title = head.meta.find((entry) => "title" in entry)?.["title"];
            const description = head.meta.find((entry) => entry["name"] === "description")?.["content"];

            expect(title).toContain(i18nOf[locale]._(AGENT_HEAD[page].title));
            expect(description).toBe(i18nOf[locale]._(AGENT_HEAD[page].description));
            expect(head.meta.find((entry) => entry["property"] === "og:locale")?.["content"]).toBe(locale === "en" ? "en_US" : "de_DE");
        }

        expect(i18nOf.en._(AGENT_HEAD.agents.title)).not.toBe(i18nOf.de._(AGENT_HEAD.agents.title));
    });
});

describe("the text of the pages", () => {
    const pages = LOCALES.flatMap((locale) => (["agents", "api"] as const).map((page) => ({ locale, page, text: textOf(content(page, locale)) })));
    const heads = LOCALES.flatMap((locale) => (["agents", "api"] as const).map((page) => `${i18nOf[locale]._(AGENT_HEAD[page].title)}\n${i18nOf[locale]._(AGENT_HEAD[page].description)}`));
    const everything = [...pages.map((entry) => entry.text), ...heads, buildLlmsTxt(ON), JSON.stringify(serverCard(ENV)), JSON.stringify(apiCatalog(ENV))];

    it("promises no result and names no competitor", () => {
        for (const text of everything) {
            expect(text).not.toMatch(/garantiert|\bsicher|abmahnsicher|rechtssicher|konform|guarantee|compliant|compliance/iu);
            expect(text).not.toMatch(COMPARED_TOOLS);
        }
    });

    it("names no client product as supported, and keeps the internal details out", () => {
        for (const { text } of pages) {
            expect(text.match(/\b(Cursor|Copilot|VS ?Code|Windsurf|Gemini|ChatGPT|Codex|Cline|Zed)\b/u)).toBeNull();
            expect(text.match(/unterstützt|supported/iu)).toBeNull();
            expect(text).not.toMatch(/RATE_LIMITER|\bbinding|impersonat|Support handelt|support acts|Cloudflare|\bWorkers?\b/iu);
        }
    });

    it("says nothing about where Lanthari runs anything", () => {
        for (const text of everything) {
            expect(text).not.toMatch(/Rechenzentrum|data cent(er|re)|\bEU\b|Frankfurt|Hosting|gehostet|hosted in|Server in /iu);
        }
    });

    it("says in the German voice 'du' and has the English text where the German one is", () => {
        for (const page of ["agents", "api"] as const) {
            const german = content(page, "de");
            const englishPage = content(page, "en");

            expect(german.intro).not.toBe(englishPage.intro);
            expect(german.sections.map((section) => section.title)).not.toStrictEqual(englishPage.sections.map((section) => section.title));
            expect(englishPage.intro).not.toMatch(/\b(und|der|die|das|ein|eine)\b/u);
        }

        expect(textOf(content("agents", "de"))).toMatch(/\bdu\b|\bdeine?[rnms]?\b/u);
        expect(textOf(content("agents", "de"))).not.toMatch(/\bSie (können|haben|müssen|dürfen|sollten|finden)\b|\bIhr(e[mnrs]?)? /u);
    });

    it("says what the sources say of the server card: its SEP file lists it as final, its extension repository still as experimental", () => {
        const german = pages.find((entry) => entry.locale === "de" && entry.page === "agents")?.text ?? "";
        const englishText = pages.find((entry) => entry.locale === "en" && entry.page === "agents")?.text ?? "";

        for (const [text, final, experimental] of [
            [german, "„Final“", "noch experimentell"],
            [englishText, '"Final"', "still calls it experimental"],
        ] as const) {
            expect(text).toContain("SEP-2127");
            expect(text).toContain(final);
            expect(text).toContain(experimental);
        }

        expect(buildLlmsTxt(ON)).toContain("noch experimentell");
        expect(buildLlmsTxt(ON)).not.toMatch(/Entwurf/u);
    });

    it("connects with the endpoint of the origin the tokens are bound to, not with SITE_URL", () => {
        for (const locale of LOCALES) {
            const text = textOf(content("agents", locale));

            expect(text).toContain(`claude mcp add --transport http lanthari ${mcpResource(ENV)}`);
            expect(text).toContain('"x-api-key"');
            expect(text).not.toContain(SITE_URL);
        }
    });

    it("renders the sheets with one h1, the headings of every section and the tool names", async () => {
        for (const locale of LOCALES) {
            const html = await render(createElement(ContentPage, { content: content("agents", locale) }), locale);

            expect(html.match(/<h1[ >]/gu)).toHaveLength(1);
            expect(html.match(/<h2[ >]/gu)).toHaveLength(content("agents", locale).sections.length);

            for (const tool of MCP_TOOLS) {
                expect(html).toContain(`<code class="bg-tint px-1.5 py-px font-mono text-[0.9em] break-words">${tool.name}</code>`);
            }
        }
    });
});

describe("the API reference", () => {
    it("lists every route of the API, with its scope, from the same source as the OpenAPI file", () => {
        for (const locale of LOCALES) {
            const text = textOf(content("api", locale));

            for (const route of API_ROUTES) {
                expect(text).toContain(`${route.method} ${route.path}`);
                expect(text).toContain(`\`${route.scope}\``);
            }

            const paths = Object.keys((openApiDocument() as { paths: Record<string, unknown> }).paths);

            expect(paths.toSorted()).toStrictEqual([...new Set(API_ROUTES.map((route) => route.path))].toSorted());
        }
    });

    it("has the errors of the API with their status and code, and the keys and scopes", () => {
        const text = textOf(content("api", "en"));

        for (const status of ["400", "401", "402", "403", "404", "409", "422", "429"]) {
            expect(text).toContain(status);
        }

        for (const code of ["validation_error", "unauthorized", "plan_limit", "forbidden", "not_found", "conflict", "unprocessable", "rate_limited"]) {
            expect(text).toContain(code);
        }

        expect(text).toContain("lnth_");
    });

    it("links the OpenAPI file and the API catalog", () => {
        const text = textOf(content("api", "de"));

        expect(text).toContain("/api/v1/openapi.json");
        expect(text).toContain("/.well-known/api-catalog");
    });
});

describe("the Markdown twin", () => {
    it("is made of the page's own data: every section title and tool, with absolute links", () => {
        for (const locale of LOCALES) {
            const page = content("agents", locale);
            const markdown = toMarkdown(page, { site: SITE_URL, token: ON.origin });

            expect(markdown.startsWith(`# ${page.title}`)).toBe(true);

            for (const section of page.sections) {
                expect(markdown).toContain(`## ${section.title}`);
            }

            for (const tool of MCP_TOOLS) {
                expect(markdown).toContain(`| \`${tool.name}\` |`);
            }

            expect(markdown).toContain(`](${SITE_URL}${agentPath(locale, "api")})`);
        }
    });

    it("is served as Markdown with noindex and a canonical link to the HTML page, in the language of its address", async () => {
        for (const locale of LOCALES) {
            const response = renderAgentMarkdown(locale, ON, i18nOf[locale], true);

            expect(response.status).toBe(200);
            expect(response.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
            expect(response.headers.get("x-robots-tag")).toBe("noindex");
            expect(response.headers.get("link")).toBe(`<${SITE_URL}${agentPath(locale)}>; rel="canonical"`);
            expect(await response.text()).toContain(content("agents", locale).title);
        }
    });
});

describe("/llms.txt", () => {
    const parsed = (text: string) => {
        const lines = text.split("\n");

        return {
            h1: lines.filter((line) => /^# /u.test(line)),
            links: [...text.matchAll(/^- \[(?<name>[^\]]+)\]\((?<url>[^)]+)\)(?::\s*(?<note>.*))?$/gmu)].map((match) => match.groups as { name: string; note?: string; url: string }),
            quote: lines.filter((line) => line.startsWith("> ")),
            sections: lines.filter((line) => /^## /u.test(line)),
        };
    };

    it("follows the convention: one H1 first, a blockquote after it, H2 sections of link lists", () => {
        const text = buildLlmsTxt(ON);
        const lines = text.split("\n");
        const { h1, links, quote, sections } = parsed(text);

        expect(lines[0]).toBe("# Lanthari");
        expect(h1).toHaveLength(1);
        expect(quote).toHaveLength(1);
        expect(lines.indexOf(quote[0] ?? "")).toBeLessThan(lines.indexOf(sections[0] ?? ""));
        expect(sections.length).toBeGreaterThanOrEqual(2);
        expect(links.length).toBeGreaterThan(5);
        expect(text.endsWith("\n")).toBe(true);
    });

    it("leaves the section about agents and the API out while the MCP server is off", () => {
        const off = buildLlmsTxt(OFF);

        expect(off).not.toMatch(/ki-agenten|agents|openapi|server-card|\/mcp/iu);
        expect(parsed(off).sections).toStrictEqual(["## Prüfen"]);
        expect(parsed(off).links.length).toBeGreaterThan(2);
    });

    it("links the agent pages, their twins, the API reference and the OpenAPI file while it is on, and writes the endpoint out", () => {
        const text = buildLlmsTxt(ON, true);
        const urls = parsed(text).links.map((link) => link.url);

        for (const url of ["/ki-agenten", "/en/agents", "/ki-agenten.md", "/en/agents.md", "/ki-agenten/api", "/en/agents/api", "/api/v1/openapi.json", "/example-report", "/check", "/pruefen", "/ruleset-changes"]) {
            expect(urls).toContain(url);
        }

        expect(text).toContain(`${mcpResource(ENV)}`);
    });
});

describe("every address a discovery document gives", () => {
    /** The routes of the app (`routeTree.gen.ts`) answer 200 for a plain GET; the Worker's router answers the rest, and the render pass fetches each. */
    const tree = readFileSync(new URL("../../src/routeTree.gen.ts", import.meta.url), "utf8");
    const appRoutes = new Set([...tree.slice(tree.indexOf("interface FileRoutesByFullPath")).matchAll(/^ {2}'(?<path>\/[^']*)': typeof/gmu)].map((match) => (match.groups?.["path"] ?? "").replace(/(?<=.)\/$/u, "")));
    const workerRoutes = new Set(["/api/v1/openapi.json", "/mcp/server-card", "/.well-known/api-catalog"]);
    /** Answers other than 200 by design: the endpoint wants a credential. */
    const NEED_CREDENTIAL = new Set(["/mcp"]);

    const pathOf = (url: string): string => (url.startsWith("/") ? url : new URL(url).pathname);

    it("is a route of the app or of the Worker, in llms.txt", () => {
        const urls = [...buildLlmsTxt(ON, true).matchAll(/\]\((?<url>[^)]+)\)/gu)].map((match) => match.groups?.["url"] ?? "");

        // A topic page has a dynamic route, so its address is compared with the list the sitemap is built from.
        const topicPages = new Set(topicSitemapEntries(true).map((entry) => entry.path));

        for (const url of urls) {
            expect(appRoutes.has(pathOf(url)) || workerRoutes.has(pathOf(url)) || topicPages.has(url), url).toBe(true);
        }
    });

    it("is a route of the app or of the Worker, in the server card and the API catalog, with the endpoint as the one exception", () => {
        const card = serverCard(ENV) as { _meta: Record<string, Record<string, string>>; remotes: Array<{ url: string }>; websiteUrl: string };
        const meta = Object.values(card._meta)[0] ?? {};
        const catalog = apiCatalog(ENV) as { linkset: Array<{ anchor: string; "service-desc": Array<{ href: string }>; "service-doc": Array<{ href: string }> }> };
        const links = [card.websiteUrl, meta["protectedResourceMetadata"] ?? "", ...(catalog.linkset[0]?.["service-desc"] ?? []).map((link) => link.href), ...(catalog.linkset[0]?.["service-doc"] ?? []).map((link) => link.href)];

        expect(card.remotes.map((remote) => pathOf(remote.url))).toStrictEqual([...NEED_CREDENTIAL]);

        for (const url of links) {
            const path = pathOf(url);

            // The protected-resource metadata and the authorisation metadata come from the sign-in plugin; the render pass fetches them.
            expect(appRoutes.has(path) || workerRoutes.has(path) || path.startsWith("/.well-known/oauth-protected-resource"), url).toBe(true);
        }

        expect(catalog.linkset[0]?.anchor).toBe(`${ENV.BETTER_AUTH_URL}/api/v1`);
    });

    it("is a route of the app for the paths the pages themselves link", () => {
        for (const locale of LOCALES) {
            for (const section of content("agents", locale).sections) {
                for (const block of section.blocks) {
                    if (block.kind === "links") {
                        for (const item of block.items) {
                            expect(appRoutes.has(item.path) || workerRoutes.has(item.path), item.path).toBe(true);
                        }
                    }
                }
            }
        }
    });
});

describe("with the MCP flag off", () => {
    it("answers 404 for each of the four pages", () => {
        expect(() => gateAgentPage(OFF)).toThrow();
        expect(gateAgentPage(ON)).toStrictEqual({ origin: ON.origin });
    });

    it("answers 404 for both Markdown twins", async () => {
        for (const locale of LOCALES) {
            const response = renderAgentMarkdown(locale, OFF, i18nOf[locale], true);

            expect(response.status).toBe(404);
            expect(await response.text()).toBe("Not found");
        }
    });

    it("shows no menu entry, no footer entry and no tile", async () => {
        const { SiteFooter } = await import("../../src/components/landing/site-footer");
        const { DesktopNav, MobileNav } = await import("../../src/components/landing/nav-menu");

        for (const agents of [OFF, ON]) {
            const html = await render(createElement("div", undefined, createElement(SiteFooter), createElement(MobileNav), createElement(DesktopNav, { anchor: { current: null } })), "de", agents);

            expect(html.includes('href="/ki-agenten"') || html.includes(">KI-Agenten<")).toBe(agents.enabled);
        }
    });
});

describe("the origins of the links", () => {
    const linksOf = (markdown: string): string[] => [...markdown.matchAll(/\]\((?<url>https?:\/\/[^)]+)\)/gu)].map((match) => match.groups?.["url"] ?? "");
    const filesOfTheTokenOrigin = new Set([OPENAPI_PATH, SERVER_CARD_PATH, API_CATALOG_PATH]);

    it("uses two different origins in these tests, so a mix-up cannot pass", () => {
        expect(new URL(ON.origin).origin).not.toBe(new URL(SITE_URL).origin);
    });

    it("puts the page links of the Markdown twin on SITE_URL and the endpoint's files on the origin the tokens are bound to", () => {
        for (const locale of LOCALES) {
            const links = linksOf(toMarkdown(content("agents", locale), { site: SITE_URL, token: ON.origin }));

            expect(links.length).toBeGreaterThan(4);
            expect(links.some((url) => url === `${ON.origin}${OPENAPI_PATH}`)).toBe(true);
            expect(links.some((url) => url === `${ON.origin}${SERVER_CARD_PATH}`)).toBe(true);
            expect(links.some((url) => url === `${SITE_URL}/privacy`)).toBe(true);
            expect(links.some((url) => url === `${SITE_URL}${agentPath(locale, "api")}`)).toBe(true);

            for (const url of links) {
                const path = new URL(url).pathname;

                expect(url.startsWith(filesOfTheTokenOrigin.has(path) ? ON.origin : SITE_URL), url).toBe(true);
            }
        }
    });

    it("serves the twin with these origins", async () => {
        const text = await renderAgentMarkdown("en", ON, i18nOf.en, true).text();

        expect(text).toContain(`](${SITE_URL}/en/agents/api)`);
        expect(text).toContain(`](${ON.origin}${SERVER_CARD_PATH})`);
        expect(text).toContain(`claude mcp add --transport http lanthari ${mcpResource(ENV)}`);
    });

    it("puts the card's website and the catalog's reference pages on SITE_URL, the endpoint and the OAuth metadata on the token origin", () => {
        const card = serverCard(ENV) as { _meta: Record<string, Record<string, string>>; remotes: Array<{ url: string }>; websiteUrl: string };
        const meta = Object.values(card._meta)[0] ?? {};
        const catalog = apiCatalog(ENV) as { linkset: Array<{ anchor: string; "service-desc": Array<{ href: string }>; "service-doc": Array<{ href: string }> }> };

        expect(card.websiteUrl).toBe(`${SITE_URL}${agentPath("en")}`);
        expect(card.remotes[0]?.url).toBe(mcpResource(ENV));
        expect(meta["protectedResourceMetadata"]?.startsWith(ON.origin)).toBe(true);
        expect(meta["authorizationServerMetadata"]?.startsWith(ON.origin)).toBe(true);
        expect(catalog.linkset[0]?.anchor.startsWith(ON.origin)).toBe(true);
        expect(catalog.linkset[0]?.["service-desc"][0]?.href).toBe(`${ON.origin}${OPENAPI_PATH}`);
        expect(catalog.linkset[0]?.["service-doc"].map((link) => link.href)).toStrictEqual([`${SITE_URL}${agentPath("de", "api")}`, `${SITE_URL}${agentPath("en", "api")}`]);
    });

    it("keeps llms.txt's page links relative and writes out only the endpoint, on the token origin", () => {
        const text = buildLlmsTxt(ON);

        expect(text).toContain(mcpResource(ENV));
        expect(text.match(/https?:\/\/[^\s)]+/gu)).toStrictEqual([mcpResource(ENV)]);
    });
});

/**
 * Sentences that said more than the code proves. Each pattern matches the old wording (checked against the text of the branch before the fix),
 * so the claim cannot come back in the page, its Markdown twin, llms.txt, the card, or the internal documents.
 */
const FALSE_CLAIMS: ReadonlyArray<{ de?: RegExp; docs?: RegExp; en?: RegExp; name: string }> = [
    { de: /Ein Client behandelt sie als Daten/u, en: /A client treats them as data/u, name: "a client's own handling of site text stated as fact" },
    { de: /das Schreiben erlaubst/u, en: /when you allow writing/u, name: "a choice of scopes the consent page does not offer" },
    { de: /Wer die Grenze überschreitet, bekommt/u, en: /Anyone who goes over the limit gets/u, name: "429 for every credential" },
    { de: /Der Token eines Betrachters/u, docs: /a viewer's token reads/u, en: /A viewer's token/u, name: "a personal token of a viewer" },
    { de: /meldet sich der Client selbst an/u, name: "registering described as signing in" },
    { de: /vollständige Weiterleitungsadresse/u, docs: /full redirect address/u, en: /full redirect address/u, name: "the full redirect address" },
    { de: /Jede Antwort ist JSON/u, docs: /Every answer is JSON/u, en: /Every answer is JSON/u, name: "no-store on every answer" },
    { de: /speichert nur einen Hash/u, docs: /store only its hash/u, en: /stores only a hash/u, name: "only a hash stored" },
    { de: /die Prüfungen sind pausiert/u, docs: /or checks are paused \|/u, en: /or checks are paused\./u, name: "a paused website as the reason for 422" },
    { de: /Rechtliche Befunde entscheiden Menschen/u, name: "legal findings that decide people" },
    { de: /folgt einem Entwurf/u, en: /follows a draft/u, name: "the card as a draft" },
];

describe("sentences that said more than the code proves", () => {
    const docs = ["../../docs/mcp.md", "../../docs/api.md"].map((path) => readFileSync(new URL(path, import.meta.url), "utf8")).join("\n");
    const rendered = (locale: BlogLocale): string =>
        [
            ...(["agents", "api"] as const).map((page) => textOf(content(page, locale))),
            toMarkdown(content("agents", locale), { site: SITE_URL, token: ON.origin }),
            JSON.stringify(serverCard(ENV)),
            buildLlmsTxt(ON),
        ].join("\n");

    for (const claim of FALSE_CLAIMS) {
        it(`no longer says: ${claim.name}`, () => {
            if (claim.de !== undefined) {
                expect(rendered("de")).not.toMatch(claim.de);
            }

            if (claim.en !== undefined) {
                expect(rendered("en")).not.toMatch(claim.en);
            }

            if (claim.docs !== undefined) {
                expect(docs).not.toMatch(claim.docs);
            }
        });
    }

    it("says in both languages that a person over the limit gets 429 with retry-after, a personal token included, and what the limit is", () => {
        for (const [locale, pattern] of [
            ["de", /je Person auf 120 in der Minute, ob mit persönlichem Token[^.]*\. Wer eine dieser Grenzen überschreitet, bekommt `429` und im Header `retry-after`/u],
            ["en", /120 a minute for a person, with a personal token[^.]*\. Whoever goes over one of these limits gets `429` and the `retry-after` header/u],
        ] as const) {
            const limits = content("agents", locale).sections.find((section) => section.id === "limits");
            const items = limits?.blocks.flatMap((block) => (block.kind === "list" ? block.items : [])) ?? [];

            expect(items.filter((item) => pattern.test(item))).toHaveLength(1);
        }
    });

    it("says that what the consent page offers is accept or decline, and the code has no checkbox or scope choice there", () => {
        const consent = readFileSync(new URL("../../src/routes/auth.consent.tsx", import.meta.url), "utf8");

        expect(consent).not.toMatch(/checkbox|Checkbox|<input/u);
        expect(consent).toContain("body: { accept }");
        expect(MCP_SCOPES).toContain("lanthari:write");
        expect(textOf(content("agents", "de"))).toContain("einzelne Scopes wählst du dort nicht ab");
        expect(textOf(content("agents", "en"))).toContain("you cannot deselect single scopes");
    });

    it("says the consent page shows the first 300 characters of the redirect address, as the page's code cuts it", () => {
        const consent = readFileSync(new URL("../../src/routes/auth.consent.tsx", import.meta.url), "utf8");

        expect(consent).toContain(".slice(0, 300)");
        expect(textOf(content("agents", "de"))).toContain("ersten 300 Zeichen der Weiterleitungsadresse");
        expect(textOf(content("agents", "en"))).toContain("first 300 characters of the redirect address");
    });

    it("says a viewer reads but cannot write when the viewer signs in through the browser, and that a viewer has no personal token", () => {
        expect(textOf(content("agents", "de"))).toMatch(/Verbindet ein Betrachter einen Agenten mit Anmeldung im Browser[^.]*schreibt aber nicht/u);
        expect(textOf(content("agents", "en"))).toMatch(/If a viewer connects an agent by signing in through the browser, the agent reads but does not write/u);
        expect(textOf(content("agents", "de"))).toContain("Einen persönlichen Token hat ein Betrachter nicht");
    });

    it("says the structured fields carry site text without markers, naming them, and that the server cannot make a client treat it as data", () => {
        expect(textOf(content("agents", "de"))).toMatch(/`urls` und `locations`[^.]*ohne Markierungen/u);
        expect(textOf(content("agents", "de"))).toContain("kann Lanthari nicht erzwingen");
        expect(textOf(content("agents", "en"))).toMatch(/`urls` and `locations`[^.]*without markers/u);
        expect(textOf(content("agents", "en"))).toContain("Lanthari cannot enforce");
    });

    it("says which API answers carry no-store, the hash and the first characters of a key, and what 422 means, in both languages", () => {
        const german = textOf(content("api", "de"));
        const englishText = textOf(content("api", "en"));

        expect(german).toContain("Die Antworten der vier Routen, auch ihre Fehler");
        expect(german).toContain("Die Abweisung je Adresse");
        expect(german).toContain("nur als Hash, dazu seine ersten Zeichen");
        expect(german).toContain("wegen Wartung angehalten");
        expect(englishText).toContain("The answers of the four routes, errors included");
        expect(englishText).toContain("The refusal per address");
        expect(englishText).toContain("only as a hash, plus its first characters");
        expect(englishText).toContain("paused for maintenance");
    });
});

describe("what the agent page and the docs say leaves through the MCP tools", () => {
    const docs = readFileSync(new URL("../../docs/mcp.md", import.meta.url), "utf8");
    const privacyOf = (locale: BlogLocale): string => {
        const section = content("agents", locale).sections.find((entry) => entry.id === "privacy");

        return (section?.blocks ?? []).map((block) => (block.kind === "p" ? block.text : "")).join(" ");
    };

    it("names the website names and addresses, the page addresses, the selectors and markup excerpts, the state of the checks and the ids, in both languages", () => {
        expect(privacyOf("de")).toMatch(/Namen und Adressen deiner Websites/u);
        expect(privacyOf("de")).toMatch(/Seitenadressen/u);
        expect(privacyOf("de")).toMatch(/Selektoren und Ausschnitten aus dem Quelltext[^.]*300 Zeichen/u);
        expect(privacyOf("de")).toMatch(/Stand und Zahlen der Prüfungen/u);
        expect(privacyOf("de")).toMatch(/Kennungen deiner Organisation und deines Kontos/u);
        expect(privacyOf("en")).toMatch(/names and addresses of your websites/u);
        expect(privacyOf("en")).toMatch(/page addresses/u);
        expect(privacyOf("en")).toMatch(/selectors and excerpts from the page source[^.]*300 characters/u);
        expect(privacyOf("en")).toMatch(/state and counts of the checks/u);
        expect(privacyOf("en")).toMatch(/ids of your organisation and of your account/u);
    });

    it("says that notes on findings do not leave, and what the agent can send back", () => {
        expect(privacyOf("de")).toMatch(/Notizen[^.]*nicht dabei/u);
        expect(privacyOf("de")).toMatch(/Status[^.]*Prüfungen starten/u);
        expect(privacyOf("en")).toMatch(/notes[^.]*not part of it/iu);
        expect(privacyOf("en")).toMatch(/status[^.]*start checks/u);
    });

    it("says it in the docs too, and that notes stay behind", () => {
        const privacy = docs.slice(docs.indexOf("## Privacy"));

        expect(privacy).toMatch(/names and addresses of the websites/u);
        expect(privacy).toMatch(/selectors and markup excerpts/u);
        expect(privacy).toMatch(/state and counts of the checks/u);
        expect(privacy).toMatch(/notes/u);
    });

    it("says that any member, a viewer included, can connect an assistant by signing in, and that only owners and admins make tokens", () => {
        const connect = (locale: BlogLocale): string => textOf(content("agents", locale));

        expect(connect("de")).toMatch(/Jedes Mitglied der Organisation kann einen Agenten mit Anmeldung im Browser verbinden, auch ein Betrachter/u);
        expect(connect("en")).toMatch(/Any member of the organisation can connect an agent by signing in through the browser, a viewer included/u);
        expect(docs).toMatch(/Any member of the organisation, a viewer included, can connect by signing in/u);
    });

    it("speaks of consents, not of grants, when an account is deleted", () => {
        expect(textOf(content("agents", "de"))).toContain("Zustimmungen für verbundene Programme");
        expect(textOf(content("agents", "en"))).toContain("consents given to connected programs");
        expect(textOf(content("agents", "de"))).not.toContain("Tokens und Freigaben");
        expect(docs).toMatch(/personal tokens and the consents/u);
    });
});

describe("the sentence a customer pastes into a coding agent", () => {
    const promptOf = (locale: BlogLocale): string => {
        const section = content("agents", locale).sections.find((entry) => entry.id === "prompt");
        const block = section?.blocks.find((entry) => entry.kind === "code");

        return block?.kind === "code" ? block.code : "";
    };

    it("names the endpoint of the origin the tokens are bound to, the three tools it uses, and who decides what", () => {
        for (const locale of LOCALES) {
            const prompt = promptOf(locale);

            expect(prompt).toContain(mcpResource(ENV));
            expect(prompt).not.toContain(SITE_URL);

            for (const name of ["get_fix_plan", "set_finding_status", "start_check"]) {
                expect(MCP_TOOLS.map((tool) => tool.name)).toContain(name);
                expect(prompt).toContain(name);
            }

            expect(prompt).toContain("fixed");
        }

        expect(promptOf("de")).toContain("rechtlich geprüft werden müssen");
        expect(promptOf("de")).toContain("ignorierte Beobachtungen entscheidet eine Person");
        expect(promptOf("en")).toContain("a person, not you, decides on findings that need legal review and on ignored findings");
    });

    it("is one sentence in the page's language, with no token, no key and no placeholder left over", () => {
        for (const locale of LOCALES) {
            const prompt = promptOf(locale);

            expect(prompt.match(/[.!?](\s|$)/gu)).toHaveLength(1);
            expect(prompt).not.toMatch(/lnth_|x-api-key|<token>|\{[a-zA-Z]+\}/u);
        }

        expect(promptOf("en")).not.toMatch(/\b(und|der|die|das|eine|Beobachtung\w*)\b/u);
    });

    it("sits after the connect section, which it points to instead of repeating the commands", () => {
        for (const locale of LOCALES) {
            const { sections } = content("agents", locale);
            const ids = sections.map((section) => section.id);

            expect(ids.indexOf("prompt")).toBe(ids.indexOf("connect") + 1);
            expect(textOf({ ...content("agents", locale), sections: sections.filter((section) => section.id === "prompt") })).not.toContain("claude mcp add");
        }
    });

    it("is fixed text of the page: the sheets render it and take no input", async () => {
        for (const locale of LOCALES) {
            const html = await render(createElement(ContentPage, { content: content("agents", locale) }), locale);

            expect(decode(html)).toContain(promptOf(locale).split(" ").slice(0, 6).join(" "));
            expect(html).not.toMatch(/<(input|textarea|form|select|button)[ >]/u);
        }
    });

    it("is in the Markdown twin as a fenced block", () => {
        for (const locale of LOCALES) {
            expect(toMarkdown(content("agents", locale), { site: SITE_URL, token: ON.origin })).toContain(`\`\`\`text\n${promptOf(locale)}\n\`\`\``);
        }
    });
});

describe("the start page's links to the agent page", () => {
    it("has one in the hero and one in its steps, in the visitor's language, while the MCP server is on", async () => {
        const { Hero } = await import("../../src/components/landing/hero");
        const german = await render(createElement(Hero), "de", ON);
        const englishHtml = await render(createElement(Hero), "en", ON);

        expect(german.match(/href="\/ki-agenten"/gu)).toHaveLength(2);
        expect(decode(german)).toContain("KI-Agenten anbinden");
        expect(decode(german)).toContain("So verbindest du deinen Agenten.");
        expect(englishHtml.match(/href="\/en\/agents"/gu)).toHaveLength(2);
        expect(decode(englishHtml)).toContain("Connect an AI agent");
        expect(decode(englishHtml)).toContain("How to connect your agent.");
    });

    it("has none while the MCP server is off or the flag is not known", async () => {
        const { Hero } = await import("../../src/components/landing/hero");

        for (const agents of [OFF, undefined]) {
            const html = await render(createElement(Hero), "de", agents);

            expect(html).not.toContain("ki-agenten");
            expect(decode(html)).not.toContain("KI-Agenten anbinden");
            expect(decode(html)).not.toContain("So verbindest du deinen Agenten.");
        }
    });
});

describe("what the key list says about how a key is stored", () => {
    it("says a hash and the first characters, as the API reference does, and not 'only a hash'", () => {
        const source = readFileSync(new URL("../../src/routes/_app.settings.tokens.tsx", import.meta.url), "utf8").replaceAll(/\s+/gu, " ");

        expect(source).not.toContain("nur einen Hash");
        expect(source).toContain("als Hash, dazu seine ersten Zeichen");
        expect(JSON.stringify(english)).toContain("plus its first characters so you can recognise it");
    });
});
