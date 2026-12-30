import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { readReport } from "../../lunora/lib/report";
import { OPERATOR_EMAIL } from "../../src/brand";
import { SnapshotLink } from "../../src/components/report/snapshot-link";
import { report } from "../support/report";

vi.mock("~/hooks/use-posthog", () => ({ usePostHog: () => ({ capture: () => undefined }) }));
vi.mock("~/components/landing/public-frame", () => ({ PublicFrame: ({ children }: { children: unknown }) => createElement("div", null, children as never) }));

const i18n = setupI18n({ locale: "de", messages: { de: {} } });
const TOKEN = "AbCdEfGhIjKlMnOpQrStUv";
const AT = Date.UTC(2026, 11, 20, 12, 30);

/** A component inside a router that knows the check page, as markup, with the query cache seeded. */
const render = async (component: unknown, seed?: unknown, state?: { ownCheck: { reused: boolean } }): Promise<string> => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    if (seed instanceof Error) {
        // A fetch that failed (no network, a server error): the query is in its error state with no data.
        queryClient.getQueryCache().build(queryClient, { queryKey: ["stored-check", TOKEN] }).setState({ error: seed, status: "error" });
    } else if (seed !== undefined) {
        queryClient.setQueryData(["stored-check", TOKEN], seed);
    }

    const root = createRootRoute();
    const routes = ["/check/$token", "/check"].map((to) => createRoute({ component: to === "/check/$token" ? (component as never) : () => null, getParentRoute: () => root, path: to }));
    const router = createRouter({ history: createMemoryHistory({ initialEntries: [`/check/${TOKEN}`] }), routeTree: root.addChildren(routes) });

    if (state) {
        router.history.replace(`/check/${TOKEN}`, state as never);
    }

    await router.load();

    return renderToStaticMarkup(createElement(QueryClientProvider, { client: queryClient }, createElement(I18nProvider, { i18n }, createElement(RouterProvider, { router }))));
};

const page = async (seed?: unknown, state?: { ownCheck: { reused: boolean } }): Promise<string> => {
    const { Route } = await import("../../src/routes/check_.$token");

    vi.spyOn(Route, "useParams").mockReturnValue({ token: TOKEN } as never);

    return render(Route.options.component, seed, state);
};

describe("the page of a stored free check", () => {
    it("shows the report of the host with its date, the validity of the link and that it is no legal assessment", async () => {
        const view = readReport(JSON.stringify(report()));

        expect(view).toBeDefined();

        const html = await page({ checkedAt: AT, expiresAt: AT + 7 * 86_400_000, host: "beispiel.de", locale: "en", report: view });

        expect(html).toContain("Ergebnis der Prüfung von beispiel.de");
        expect(html).toContain("Stand:");
        expect(html).toContain("keine rechtliche Beurteilung");
        expect(html).toContain("Dieser Link gilt bis");
        // The page says that an automatic check can be wrong, and where to write about a mistake or data to remove, with the operator's address from the brand file.
        expect(html).toContain("Automatische Prüfungen können Befunde übersehen oder melden, die bei näherer Prüfung nicht zutreffen, etwa weil eine Seite nicht erreichbar war.");
        expect(html).toContain("Fehler in diesem Ergebnis oder Daten, die entfernt werden sollen? Schreib an");
        expect(html).toContain(`href="mailto:${OPERATOR_EMAIL}"`);
        expect(html).toContain(`>${OPERATOR_EMAIL}</a>`);
        expect(html).toContain('href="/check"');
        // The report is marked with the language it was made in.
        expect(html).toContain('lang="en"');
    });

    it("gives the visitor who ran the check the link to send and the way to regular checks; whoever opens the link gets neither", async () => {
        const stored = { checkedAt: AT, expiresAt: AT + 7 * 86_400_000, host: "beispiel.de", locale: "de", report: readReport(JSON.stringify(report())) };
        const own = await page(stored, { ownCheck: { reused: false } });
        const reused = await page(stored, { ownCheck: { reused: true } });
        const other = await page(stored);

        expect(own).toContain("Link zu diesem Ergebnis");
        // The link comes before the report, the offer after it.
        expect(own.indexOf("Link zu diesem Ergebnis")).toBeLessThan(own.indexOf('lang="de"'));
        expect(own.indexOf("Website überwachen")).toBeGreaterThan(own.indexOf('lang="de"'));
        expect(own).not.toContain("Eine eigene Website prüfen?");
        expect(own).not.toContain("erst nach 6 Stunden neu geprüft");
        expect(reused).toContain("erst nach 6 Stunden neu geprüft");
        expect(other).not.toContain("Link zu diesem Ergebnis");
        expect(other).not.toContain("Website überwachen");
        expect(other).toContain("Eine eigene Website prüfen?");
    });

    it("says the link is no longer valid for a link the server did not know, and shows no report", async () => {
        const html = await page("gone");

        expect(html).toContain("Dieser Link gilt nicht mehr");
        expect(html).not.toContain("Stand:");
        expect(html).toContain('href="/check"');
    });

    it("tells a link that is gone (404) from a result that could not be fetched (anything else throws), so the page does not call a good link dead", async () => {
        const { fetchStored } = await import("../../src/routes/check_.$token");
        const answer = (status: number, body: unknown = {}) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

        vi.stubGlobal("fetch", answer(404));
        expect(await fetchStored(TOKEN)).toBe("gone");

        vi.stubGlobal("fetch", answer(503));
        await expect(fetchStored(TOKEN)).rejects.toThrow(/503/);

        vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
        await expect(fetchStored(TOKEN)).rejects.toThrow(TypeError);

        // An answer that is no report is gone, not an error.
        vi.stubGlobal("fetch", answer(200, { checkedAt: 1, expiresAt: 2, origin: "https://beispiel.de", report: { nonsense: true } }));
        expect(await fetchStored(TOKEN)).toBe("gone");

        vi.unstubAllGlobals();
    });

    it("says nothing about a result while it loads", async () => {
        const html = await page();

        expect(html).toContain('aria-busy="true"');
        expect(html).not.toContain("Dieser Link gilt nicht mehr");
    });
});

describe("the link to a result on the check page", () => {
    const link = (reused: boolean) => renderToStaticMarkup(createElement(I18nProvider, { i18n }, createElement(SnapshotLink, { checkedAt: AT, expiresAt: AT + 7 * 86_400_000, reused, token: TOKEN })));

    it("says how long the link lives and who can read it", () => {
        const html = link(false);

        expect(html).toContain("Link zu diesem Ergebnis");
        expect(html).toContain("Der Link gilt bis");
        expect(html).toContain("Er ist ein zufälliger Code und nicht zu erraten. Wer ihn kennt, kann diesen Bericht lesen");
        expect(html).toContain("wer dieselbe Website innerhalb von 6 Stunden nach dieser Prüfung prüft, bekommt denselben Link");
        expect(html).toContain("mit „noindex“ markiert");
        expect(html).not.toContain("gesperrt");
        expect(html).toContain("Link kopieren");
        expect(html).not.toContain("höchstens");
    });

    it("says that a reused result is an earlier one, and how often a page is really run", () => {
        const html = link(true);

        expect(html).toContain("Dieses Ergebnis ist vom");
        expect(html).toContain("erst nach 6 Stunden neu geprüft");
    });
});
