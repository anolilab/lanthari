import { describe, expect, it, vi } from "vitest";

import { SITE_URL } from "../../src/brand";
import { RULE_CHANGES } from "../../src/content/rule-changes";
import { sectionAddress, sectionLocale, sectionTwin } from "../../src/lib/section-address";
import { localeOfPublicPath, publicSitemapEntries, twinOfPublicPath } from "../../src/lib/sections";
import { AGENTS_OFF } from "../../src/lib/site-flags";
import type { SiteFlags } from "../../src/lib/site-flags";

const env = vi.hoisted(() => ({ values: {} as Record<string, string | undefined> }));

vi.mock("../../lunora/lib/env", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../lunora/lib/env")>()),
    readEnv: async (_context: unknown, name: string) => env.values[name],
}));

const doc = (path: string, extra: Record<string, unknown> = {}) => ({
    checked: "2026-12-12",
    description: "Beschreibung.",
    draft: false,
    group: "scanner",
    info: { path },
    published: "2026-12-01",
    sources: [],
    structuredData: async () => ({ contents: [{ content: "ein zwei drei" }], headings: [] }),
    tags: [],
    title: `Titel ${path}`,
    tool: `Tool ${path}`,
    ...extra,
});

vi.mock("~/lib/collections", () => ({
    blog: { entries: [doc("a.mdx", { updated: "2026-12-05" }), doc("a.en.mdx"), doc("b.en.mdx", { published: "2026-11-01" })] },
    vergleich: { entries: [doc("t1.mdx", { updated: "2026-12-10" }), doc("t1.en.mdx"), doc("t2.mdx", { checked: "2026-12-11", group: "banner" }), doc("draft.mdx", { draft: true })] },
}));

const ON: SiteFlags = { agentAccess: { enabled: true, origin: "https://app.example" }, paidPlansOnSale: false, topicPagesIndexed: true };
const OFF: SiteFlags = { agentAccess: AGENTS_OFF, paidPlansOnSale: false, topicPagesIndexed: false };

describe("the address of a section", () => {
    const address = sectionAddress({ de: "/ki-agenten", en: "/en/agents" }, "./");

    it("forces the language of its root, up to a slash, a dot or the end of the path", () => {
        expect(sectionLocale(address, "/ki-agenten")).toBe("de");
        expect(sectionLocale(address, "/ki-agenten/api")).toBe("de");
        expect(sectionLocale(address, "/en/agents.md")).toBe("en");
        expect(sectionLocale(address, "/agentsx")).toBeUndefined();
        expect(sectionLocale(address, "/blog/agents")).toBeUndefined();
    });

    it("swaps the root and keeps the rest of the path", () => {
        expect(sectionTwin(address, "/en/agents/api", "de")).toBe("/ki-agenten/api");
        expect(sectionTwin(address, "/ki-agenten.md", "en")).toBe("/en/agents.md");
        expect(sectionTwin(address, "/check", "en")).toBeUndefined();
    });

    it("lets a section that has no files beside its pages stop at the slash", () => {
        const pages = sectionAddress({ de: "/vergleich", en: "/en/compare" }, "/");

        expect(sectionLocale(pages, "/en/compare/a")).toBe("en");
        expect(sectionLocale(pages, "/en/compare.md")).toBeUndefined();
    });
});

describe("the list of public sections", () => {
    it("tells the language of every section's address, and of no other path", () => {
        const expected: Array<[string, "de" | "en" | undefined]> = [
            ["/vergleich/a", "de"],
            ["/en/compare", "en"],
            ["/pruefen/barrierefreiheit", "de"],
            ["/en/checks/accessibility", "en"],
            ["/ki-agenten/api", "de"],
            ["/en/agents.md", "en"],
            ["/integrationen", "de"],
            ["/en/integrations", "en"],
            ["/hilfe", "de"],
            ["/en/support", "en"],
            ["/check", "de"],
            ["/en/check", "en"],
            ["/check/some-token", undefined],
            ["/checks", undefined],
            ["/checksum", undefined],
            ["/blog/agents", "de"],
            ["/en/blog/agents", "en"],
            ["/", "de"],
            ["/en", "en"],
            ["/legal-notice", undefined],
            ["/en/leads-nowhere", "en"],
            ["/english", undefined],
        ];

        for (const [path, locale] of expected) {
            expect(localeOfPublicPath(path), path).toBe(locale);
        }
    });

    it("finds the same page in the other language, and none outside the sections", () => {
        expect(twinOfPublicPath("/vergleich/a", "en")).toBe("/en/compare/a");
        expect(twinOfPublicPath("/en/checks/shop-duties", "de")).toBe("/pruefen/shop-pflichten");
        expect(twinOfPublicPath("/en/agents/api", "de")).toBe("/ki-agenten/api");
        expect(twinOfPublicPath("/en/support", "de")).toBe("/hilfe");
        expect(twinOfPublicPath("/blog/a", "en")).toBe("/en/blog/a");
        expect(twinOfPublicPath("/check", "en")).toBe("/en/check");
        expect(twinOfPublicPath("/en", "de")).toBe("/");
        expect(twinOfPublicPath("/legal-notice", "en")).toBeUndefined();
    });

    const articles = { de: [], en: [{ lastmod: "2026-12-12", slug: "a" }] };
    const BLOG = ["/blog", "/en/blog", "/en/blog/a"];

    const comparisons = {
        de: [
            { lastmod: "2026-12-10", slug: "t1" },
            { lastmod: "2026-12-11", slug: "t2" },
        ],
        en: [],
    };

    it("lists a comparison index only when its language has a page, and the sections behind a switch only while it is on", () => {
        expect(publicSitemapEntries({ articles, comparisons, flags: OFF }).map((entry) => entry.path)).toStrictEqual([...BLOG, "/vergleich", "/vergleich/t1", "/vergleich/t2", "/integrationen", "/en/integrations", "/hilfe", "/en/support"]);

        const paths = publicSitemapEntries({ articles, comparisons, flags: ON }).map((entry) => entry.path);

        expect(paths.slice(0, 6)).toStrictEqual([...BLOG, "/vergleich", "/vergleich/t1", "/vergleich/t2"]);
        expect(paths).toContain("/pruefen/impressum-datenschutz");
        expect(paths).toContain("/en/checks");
        expect(paths.slice(-4)).toStrictEqual(["/ki-agenten", "/ki-agenten/api", "/en/agents", "/en/agents/api"]);
        expect(paths.indexOf("/pruefen")).toBeLessThan(paths.indexOf("/ki-agenten"));
        expect(publicSitemapEntries({ articles, comparisons, flags: ON })).toContainEqual({ lastmod: "2026-12-10", path: "/vergleich/t1" });
    });

    it("lists one switch without the other", () => {
        const only = (flags: SiteFlags): string[] => publicSitemapEntries({ articles, comparisons: { de: [], en: [] }, flags }).map((entry) => entry.path);

        expect(only({ ...OFF, topicPagesIndexed: true }).every((path) => /^\/(?:blog|en\/blog|pruefen|en\/checks|integrationen|en\/integrations|hilfe|en\/support)/u.test(path))).toBe(true);
        expect(only({ ...OFF, agentAccess: ON.agentAccess })).toStrictEqual([...BLOG, "/integrationen", "/en/integrations", "/hilfe", "/en/support", "/ki-agenten", "/ki-agenten/api", "/en/agents", "/en/agents/api"]);
        expect(only(OFF)).toStrictEqual([...BLOG, "/integrationen", "/en/integrations", "/hilfe", "/en/support"]);
    });
});

describe("the files the sitemap and llms.txt are built from", () => {
    const FLAG_SETS = [
        ["both off", OFF],
        ["agents only", { ...OFF, agentAccess: ON.agentAccess }],
        ["topics only", { ...OFF, topicPagesIndexed: true }],
        ["both on", ON],
    ] as const;

    const setEnv = (flags: SiteFlags): void => {
        env.values = {
            BETTER_AUTH_URL: flags.agentAccess.enabled ? flags.agentAccess.origin : undefined,
            MCP_ENABLED: flags.agentAccess.enabled ? "1" : undefined,
            TOPIC_PAGES_INDEXED: flags.topicPagesIndexed ? "1" : undefined,
        };
    };

    type Handlers = { Route: { options: { server: { handlers: { GET: () => Promise<Response> } } } } };

    for (const [name, flags] of FLAG_SETS) {
        it(`serve the sitemap with ${name}`, async () => {
            setEnv(flags);

            const { Route } = (await import("../../src/routes/sitemap[.]xml")) as unknown as Handlers;
            const response = await Route.options.server.handlers.GET();

            expect(response.headers.get("content-type")).toBe("application/xml; charset=utf-8");

            // The rule changes' date moves with every new entry of the rule log, so the snapshot holds a placeholder for it.
            const xml = await response.text();
            const dated = (prefix: string, date: string | undefined): string => `<loc>${SITE_URL}${prefix}/ruleset-changes</loc><lastmod>${String(date)}</lastmod>`;
            const fixed = ["", "/en"].reduce((text, prefix) => {
                expect(text).toContain(dated(prefix, RULE_CHANGES[0]?.date));

                return text.replace(dated(prefix, RULE_CHANGES[0]?.date), dated(prefix, "RULE_CHANGES[0].date"));
            }, xml);

            expect(fixed).toMatchSnapshot();
        });

        it(`serve llms.txt with ${name}`, async () => {
            setEnv(flags);

            const { Route } = (await import("../../src/routes/llms[.]txt")) as unknown as Handlers;
            const response = await Route.options.server.handlers.GET();

            expect(response.headers.get("cache-control")).toBe("public, max-age=300");
            const text = await response.text();

            expect(text.startsWith("# Lanthari\n")).toBe(true);
            expect(text).toContain("](/blog/a)");
            expect(text).toContain("](/en/blog/b)");
            expect(text).toMatchSnapshot();
        });
    }
});
