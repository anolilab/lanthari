import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { StatementDraftPanel } from "../../src/components/app/statement-draft";
import { messages as english } from "../../src/locales/en/messages.po";
import { ConsentManagerProvider } from "../../src/providers/consent-provider";
import { buildDraft } from "../../lunora/lib/statement-draft";

// With the paid plans on sale; `paid-plans.test.tsx` covers the sentence the way to the plans carries until then.
vi.mock("../../src/hooks/use-paid-plans", () => ({ usePaidPlansOnSale: () => true }));

const answered = vi.hoisted(() => ({ data: undefined as unknown }));

// The panel reads what the server says about the draft; rendered alone there is no connection, so the test says what it would answer.
vi.mock("@lunora/react", () => ({ useMutation: () => ({ mutate: vi.fn(), pending: false }), useQuery: () => answered.data }));

/** The panel of the draft of the accessibility information as markup, in both languages, for each state the server can answer. */

const i18nOf = { de: setupI18n({ locale: "de", messages: { de: {} } }), en: setupI18n({ locale: "en", messages: { en: english } }) };

const ANSWERS = { contact: "barrieren@kunde.example.de", date: "2026-12-04", description: "Wir buchen Termine online.", serviceName: "Praxis Kunde" };
const DRAFT = buildDraft({
    answers: ANSWERS,
    barriers: ["Schaltflächen ohne Namen (WCAG 4.1.2)"],
    gaps: { documents: false, incomplete: false },
    ignored: 0,
    manual: [],
    now: Date.parse("2026-12-05T10:00:00Z"),
    pagesChecked: 12,
    review: 0,
    rulesVersion: 7,
    scannedOn: "2026-12-03",
});

const STATES = {
    area: { state: "area" },
    "no run": { state: "no-run" },
    plan: { state: "plan" },
    "ready with a draft": { answers: ANSWERS, draft: DRAFT, runId: "run", state: "ready" },
    "ready without a draft": { answers: null, draft: null, runId: "run", state: "ready" },
} as const;

/** The order of the classes in an element is no part of what the page looks like, so each list is sorted before it is compared. */
const sortedClasses = (markup: string): string => markup.replaceAll(/ class="([^"]*)"/gu, (_all, classes: string) => ` class="${classes.split(" ").toSorted().join(" ")}"`);

const html = async (locale: "de" | "en", state: keyof typeof STATES | undefined): Promise<string> => {
    answered.data = state === undefined ? undefined : STATES[state];

    const root = createRootRoute({ component: () => createElement(StatementDraftPanel, { shard: { shardKey: "org" }, siteId: "site1" }) });
    const router = createRouter({ history: createMemoryHistory({ initialEntries: ["/"] }), routeTree: root.addChildren([createRoute({ getParentRoute: () => root, path: "/" })]) });

    await router.load();

    return sortedClasses(renderToStaticMarkup(createElement(I18nProvider, { i18n: i18nOf[locale] }, createElement(ConsentManagerProvider, undefined, createElement(RouterProvider, { router })))));
};

describe("the panel of the draft of the accessibility information", () => {
    it.each(["de", "en"] as const)("is the same markup in %s while it loads", async (locale) => {
        expect(await html(locale, undefined)).toMatchSnapshot();
    });

    it.each(["de", "en"] as const)("is the same markup in %s for each state", async (locale) => {
        for (const state of Object.keys(STATES) as (keyof typeof STATES)[]) {
            expect(await html(locale, state)).toMatchSnapshot(state);
        }
    });

    it("sends a person on a plan without the draft to the plans, and a person without a check to the website", async () => {
        expect(await html("de", "plan")).toContain('href="/settings/billing"');
        expect(await html("de", "no run")).toContain('href="/sites/site1"');
    });
});
