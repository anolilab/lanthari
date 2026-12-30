import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { FindingList } from "../../src/components/app/finding-list";
import { MeProvider } from "../../src/components/app/me-context";
import { OrgDataProvider } from "../../src/components/app/org-data";
import { groupFindings } from "../../src/lib/finding-groups";
import { messages as english } from "../../src/locales/en/messages.po";
import { ConsentManagerProvider } from "../../src/providers/consent-provider";
import type { AcrossRow } from "../../lunora/findings";

// The list reads who can be assigned through Lunora; rendered alone there is no connection, so the test says nobody can.
vi.mock("@lunora/react", () => ({ useAction: () => ({ call: vi.fn(), pending: false }), useMutation: () => ({ mutate: vi.fn(), pending: false }), useQuery: () => undefined }));

// The issue menu builds the link to the report from the address of the page, which a render on the server does not have.
vi.stubGlobal("location", { origin: "https://app.example" });

/** The list of observations as markup, in both languages: a plain row per observation, and one entry per finding when several websites have it. */

const i18nOf = { de: setupI18n({ locale: "de", messages: { de: {} } }), en: setupI18n({ locale: "en", messages: { en: english } }) };

const row = (anchor: string, ruleId: string, siteId: string, extra: Partial<AcrossRow> = {}): AcrossRow => ({
    anchor,
    assigneeId: null,
    clientId: null,
    clientName: null,
    fresh: false,
    lastSeenAt: null,
    page: null,
    ruleId,
    runId: "run",
    severity: "high",
    siteId,
    siteName: siteId,
    status: "open",
    title: `Befund ${ruleId}`,
    ...extra,
});

const ROWS = [
    row("a1", "r1", "s1", { clientName: "Muster GmbH", fresh: true }),
    row("a2", "r1", "s2", { severity: "medium" }),
    row("b1", "r2", "s1", { severity: "low", status: "fixed" }),
    row("c1", "r3", "s3", { severity: "medium" }),
];

const html = async (locale: "de" | "en", canTriage: boolean, grouped: boolean): Promise<string> => {
    const root = createRootRoute({
        component: () =>
            createElement(
                MeProvider,
                { value: { name: undefined, orgRole: "owner", organizationId: "org", userId: "user" } },
                createElement(OrgDataProvider, { seats: undefined }, createElement(FindingList, { canTriage, groups: grouped ? groupFindings(ROWS) : undefined, rows: ROWS, shard: { shardKey: "org" } })),
            ),
    });
    const router = createRouter({ history: createMemoryHistory({ initialEntries: ["/"] }), routeTree: root.addChildren([createRoute({ getParentRoute: () => root, path: "/" })]) });

    await router.load();

    return renderToStaticMarkup(createElement(I18nProvider, { i18n: i18nOf[locale] }, createElement(ConsentManagerProvider, undefined, createElement(RouterProvider, { router }))));
};

describe("the list of observations", () => {
    it.each([
        ["de", true, false],
        ["de", false, true],
        ["de", true, true],
        ["en", true, true],
        ["en", false, false],
    ] as const)("is the same markup in %s (may triage: %s, grouped: %s)", async (locale, canTriage, grouped) => {
        expect(await html(locale, canTriage, grouped)).toMatchSnapshot();
    });

    it("words the severity of a row and of a group", async () => {
        const markup = await html("de", false, true);

        expect(markup).toContain("hoch");
        expect(markup).toContain("mittel");
        expect(markup).toContain("niedrig");
    });
});
