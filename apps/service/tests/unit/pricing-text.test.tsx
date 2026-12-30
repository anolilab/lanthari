import { readFileSync } from "node:fs";

import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { Channels } from "../../src/components/landing/channels";
import { Plans } from "../../src/components/landing/pricing";
import { trialBillingNotice } from "../../src/lib/intl/messages";
import { DOWNGRADE_HISTORY_GRACE_DAYS } from "../../lunora/lib/billing";
import { MAX_PAGES_PER_CHECK, PLANS } from "../../lunora/plans";

vi.mock("../../src/hooks/use-agent-access", () => ({ useAgentAccess: () => ({ enabled: false, origin: "" }) }));
// These texts are the ones of plans that can be bought; `paid-plans.test.tsx` reads the ones that hold until then.
vi.mock("../../src/hooks/use-paid-plans", () => ({ usePaidPlansOnSale: () => true }));

/**
 * The prices and plan texts say what `lunora/plans.ts` holds, and only that. The figures in the claims below are written out here on purpose:
 * a changed limit fails this test until the texts that repeat it (the pricing page, the terms, the comparison pages) have been read again.
 */

const i18n = setupI18n({ locale: "de", messages: { de: {} } });

const textOf = async (component: () => ReturnType<typeof createElement>): Promise<string> => {
    const root = createRootRoute({ component });
    const router = createRouter({
        history: createMemoryHistory({ initialEntries: ["/"] }),
        routeTree: root.addChildren([createRoute({ getParentRoute: () => root, path: "/" })]),
    });

    await router.load();

    return renderToString(createElement(I18nProvider, { i18n }, createElement(RouterProvider, { router })))
        .replaceAll(/<[^>]*>/gu, " ")
        .replaceAll("&#x27;", "'")
        .replaceAll(/\s+/gu, " ");
};

const read = (file: string): string => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");

describe("the limits the texts rest on", () => {
    it("are 20, 60 and 150 pages, 1, 3 and 25 sites, 30, 365 and 730 days of history, with 150 the most a check reads in all", () => {
        expect(PLANS.map((plan) => [plan.id, plan.limits.pagesPerCheck, plan.limits.sites, plan.limits.historyDays])).toEqual([
            ["free", 20, 1, 30],
            ["pro", 60, 3, 365],
            ["agency", 150, 25, 730],
        ]);
        expect(MAX_PAGES_PER_CHECK).toBe(150);
        expect(DOWNGRADE_HISTORY_GRACE_DAYS).toBe(30);
    });

    it("keep the largest check within what the engine reads in all", () => {
        expect(read("../../src/lib/site-check/discover/limits.ts")).toContain(`const MAX_SAMPLE_PAGES = ${String(MAX_PAGES_PER_CHECK)};`);
        expect(Math.max(...PLANS.map((plan) => plan.limits.pagesPerCheck))).toBeLessThanOrEqual(MAX_PAGES_PER_CHECK);
    });

    it("give the export to every plan and the HTTP API to Pro and Agency only", () => {
        expect(PLANS.map((plan) => [plan.id, plan.limits.reportExport, plan.limits.api])).toEqual([
            ["free", true, false],
            ["pro", true, true],
            ["agency", true, true],
        ]);
    });
});

describe("the pricing page", () => {
    it("counts the pages of a check as pages besides the fixed ones, except where a plan reaches the most a check reads in all", async () => {
        const text = await textOf(() => createElement(Plans));

        expect(text).toContain("20 weitere Seiten je Prüfung");
        expect(text).toContain("60 weitere Seiten je Prüfung");
        expect(text).toContain("bis zu 150 Seiten je Prüfung insgesamt");
        expect(text).not.toContain("150 weitere");
        // The comparison table says the same per cell.
        expect(text).toMatch(/Seiten je Prüfung 20 weitere 60 weitere bis zu 150 insgesamt/u);
    });

    it("names the export on every plan, and says who the prices are for next to them", async () => {
        const text = await textOf(() => createElement(Plans));

        expect(text.split("Export als JSON und CSV, Druckansicht als PDF").length - 1).toBeGreaterThanOrEqual(PLANS.length);
        expect(text).not.toContain("Export als PDF und JSON");
        expect(text).toContain("Nur für Unternehmen und Selbstständige. Preise netto, zzgl. USt.");
        // One note by each price that is paid for, besides the one under the table.
        expect(text.split("Nur für Unternehmen und Selbstständige. Preise netto, zzgl. USt.").length - 1).toBeGreaterThanOrEqual(PLANS.filter((plan) => plan.priceMinor > 0).length);
    });

    it("says on the page of the channels that the export is in every plan and not in the API of Free", async () => {
        const text = await textOf(() => createElement(Channels));

        expect(text).toContain("Berichte lassen sich in jedem Tarif als JSON und CSV exportieren und über die Druckansicht als PDF speichern.");
        expect(text).toContain("API und Schlüssel gibt es in Pro und Agency");
    });
});

describe("the billing page", () => {
    it("says what happens to the runs after the change to Free, with the days of the grace", () => {
        const notice = trialBillingNotice(i18n, "1. Dezember 2026");

        expect(notice).toContain(`Danach wechselt die Organisation auf Free. Websites über dem Limit werden pausiert, nicht gelöscht. Berichte, die älter sind als die Aufbewahrungszeit von Free, werden ${String(DOWNGRADE_HISTORY_GRACE_DAYS)} Tage nach dem Wechsel gelöscht; lade sie vorher herunter.`);
        expect(notice).not.toContain("gelöscht wird nichts");
    });

    it("carries the same sentence in the failed-payment and the cancelled notice, the terms line with its two links, and the note by the prices", () => {
        const source = read("src/routes/_app.settings.billing.tsx");

        expect(source).not.toContain("gelöscht wird nichts");
        expect(source.match(/nicht gelöscht\. Berichte, die älter sind als die Aufbewahrungszeit von Free, werden/gu)?.length).toBe(2);
        expect(source).toContain("{historyGraceDays} Tage");
        expect(source).toContain("Mit dem Kauf gelten unsere");
        expect(source).toContain('to="/terms"');
        expect(source).toContain('href="https://creem.io/buyer-terms"');
        expect(source).toContain("von Creem; Creem ist Verkäuferin und stellt die Rechnung aus.");
        expect(source).toContain("Nur für Unternehmen und Selbstständige. Preise netto, zzgl. USt.");
    });
});
