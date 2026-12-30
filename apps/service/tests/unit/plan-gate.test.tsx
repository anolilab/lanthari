import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { createElement } from "react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { PlanGate, PlansLink } from "../../src/components/app/plan-gate";
import { ranOwnRules } from "../../src/lib/own-rules";

const i18n = setupI18n({ locale: "de", messages: { de: {} } });

const render = async (node: ReactNode): Promise<string> => {
    const root = createRootRoute({ component: () => node });
    const router = createRouter({ history: createMemoryHistory({ initialEntries: ["/"] }), routeTree: root.addChildren([createRoute({ getParentRoute: () => root, path: "/" })]) });

    await router.load();

    return renderToStaticMarkup(createElement(I18nProvider, { i18n }, createElement(RouterProvider, { router })));
};

describe("the card for a feature the plan does not have", () => {
    it("names the plan in its title, says what the plan adds, and links to the plans", async () => {
        const html = await render(createElement(PlanGate, { className: "max-w-[40rem]", id: "plan-h", title: "Mit dem Agency-Plan" }, "Berichte tragen dann dein Logo."));

        expect(html).toContain('role="region"');
        expect(html).toContain('aria-labelledby="plan-h"');
        expect(html).toContain('id="plan-h"');
        expect(html).toContain("max-w-[40rem]");
        expect(html).toContain("Mit dem Agency-Plan");
        expect(html).toContain("Berichte tragen dann dein Logo.");
        expect(html).toContain('href="/settings/billing"');
        expect(html).toContain("Pläne ansehen");
    });

    it("has the link alone for a place that carries its own sentence", async () => {
        expect(await render(createElement(PlansLink))).toContain('href="/settings/billing"');
    });
});

describe("ranOwnRules", () => {
    it("is true only for a report of that country whose own rules were on in the check", () => {
        expect(ranOwnRules({ areaRules: ["ch"], legalArea: "ch" }, "ch")).toBe(true);
        expect(ranOwnRules({ areaRules: [], legalArea: "ch" }, "ch")).toBe(false);
        expect(ranOwnRules({ areaRules: ["ch"], legalArea: "at" }, "ch")).toBe(false);
        expect(ranOwnRules({ areaRules: ["at"], legalArea: "de" }, "at")).toBe(false);
        expect(ranOwnRules({ areaRules: ["at"], legalArea: undefined }, "at")).toBe(false);
    });
});
