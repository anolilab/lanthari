import { setupI18n } from "@lingui/core";
import type { I18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";

import { CHANNEL_KINDS } from "../../lunora/lib/channel-url";
import { MCP_TOOLS } from "../../lunora/mcp/catalog";
import { GuideList } from "../../src/components/integrations/guide-list";
import { alertGuides, assistantGuides, assistantPrompts, BUNDLE_FILES, bundleSteps, developmentGuides, firstPrompt, planNote, PLUGIN_BUNDLE_VERSION } from "../../src/components/integrations/integrations-content";
import { ASSISTANTS, LISTINGS } from "../../src/lib/integrations/listings";
import { dynamicActivate } from "../../src/lib/intl/client";

const ENDPOINT = "https://app.example/mcp";
const catalogs = {} as Record<"de" | "en", I18n>;

beforeAll(async () => {
    for (const locale of ["de", "en"] as const) {
        catalogs[locale] = setupI18n();
        // eslint-disable-next-line no-await-in-loop -- two catalogs
        await dynamicActivate(catalogs[locale], locale);
    }
});

const guidesOf = (i18n: I18n, agents = true) => ({
    alerts: alertGuides(i18n),
    assistants: assistantGuides(i18n, ENDPOINT),
    development: developmentGuides({ agents, i18n, locale: "de", origin: "https://app.example" }),
});

describe.each(["de", "en"] as const)("the guides in %s", (locale) => {
    it("have one guide per assistant, channel and issue tracker of the code, each with an address of its own", () => {
        const { alerts, assistants, development } = guidesOf(catalogs[locale]);

        expect(assistants.map((guide) => guide.id)).toStrictEqual([...ASSISTANTS]);
        expect(alerts.map((guide) => guide.id)).toStrictEqual(["email", ...CHANNEL_KINDS]);
        expect(development.map((guide) => guide.id)).toStrictEqual(["api", "ci", "github", "gitlab"]);

        const ids = [...assistants, ...alerts, ...development].map((guide) => guide.id);

        expect(new Set(ids).size).toBe(ids.length);
    });

    it("give every assistant the server's address and a first question that starts and changes nothing", () => {
        const prompt = firstPrompt(catalogs[locale]);

        for (const guide of guidesOf(catalogs[locale]).assistants) {
            expect(guide.steps.some((step) => step.code?.includes(ENDPOINT)), guide.id).toBe(true);
            expect(guide.prompt).toBe(prompt);
        }

        expect(prompt).toMatch(locale === "de" ? /Starte keine neue Prüfung und ändere keinen Status/u : /Do not start a new check and do not change any status/u);
        expect(MCP_TOOLS.filter((tool) => tool.scope === "write").some((tool) => prompt.includes(tool.name))).toBe(false);
    });

    it("have their whole text in the page without JavaScript", () => {
        const { assistants } = guidesOf(catalogs[locale]);
        const html = renderToStaticMarkup(
            <I18nProvider i18n={catalogs[locale]}>
                <GuideList guides={assistants} />
            </I18nProvider>,
        );

        for (const guide of assistants) {
            expect(html).toContain(`id="guide-${guide.id}"`);
        }

        expect(html).toContain(firstPrompt(catalogs[locale]));
        expect(html).toContain("claude mcp add --transport http lanthari https://app.example/mcp");
    });
});

describe("what depends on a switch", () => {
    it("shows a connect button for a guide with a listing, and none for one without", () => {
        expect(LISTINGS).toStrictEqual({ claude: "https://claude.ai/directory/lanthari" });

        const [guide] = guidesOf(catalogs.en).assistants;
        const html = (listing: string | undefined): string =>
            renderToStaticMarkup(
                <I18nProvider i18n={catalogs.en}>
                    <GuideList guides={guide === undefined ? [] : [{ ...guide, listing }]} />
                </I18nProvider>,
            );

        expect(html(undefined)).not.toContain("Connect with");
        expect(html("https://directory.example/lanthari")).toContain('href="https://directory.example/lanthari"');
    });

    it("links the API reference only while its page exists", () => {
        expect(guidesOf(catalogs.de).development[0]?.links).toHaveLength(2);
        expect(guidesOf(catalogs.de, false).development[0]?.links).toBeUndefined();
    });

    it("says that the paid plans cannot be booked yet, until they are on sale", () => {
        expect(planNote(catalogs.de, "alerts", false)).toMatch(/Pro und Agency\. Pro und Agency kommen später/u);
        expect(planNote(catalogs.de, "alerts", true)).toBe("Alarme gibt es in Pro und Agency.");
    });
});

describe.each(["de", "en"] as const)("the assistant bundle and prompts in %s", (locale) => {
    it("has ready-made prompts whose text is in the active language", () => {
        const prompts = assistantPrompts(catalogs[locale]);

        expect(prompts.map((entry) => entry.id)).toStrictEqual(["work-plan", "open-findings", "explain-finding", "compare-checks", "recheck"]);

        for (const entry of prompts) {
            expect(entry.title).not.toBe("");
            expect(entry.prompt).not.toBe("");
        }

        expect(prompts[0]?.prompt).toContain("Lanthari");
    });

    it("explains how to install the local bundle and links the versioned download", () => {
        expect(bundleSteps(catalogs[locale])).toHaveLength(3);
        expect(BUNDLE_FILES.zip()).toBe(`/downloads/lanthari-plugin-${PLUGIN_BUNDLE_VERSION}.zip`);
        expect(BUNDLE_FILES.skill).toBe("/downloads/lanthari-work-plan-SKILL.md");
    });
});

describe("the prompts in both languages", () => {
    it("are translated rather than one language shown in the other catalogue", () => {
        expect(assistantPrompts(catalogs.de)[0]?.title).not.toBe(assistantPrompts(catalogs.en)[0]?.title);
        expect(assistantPrompts(catalogs.de)[0]?.prompt).not.toBe(assistantPrompts(catalogs.en)[0]?.prompt);
    });
});
