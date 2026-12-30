import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { createElement } from "react";
import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { MeProvider } from "../../src/components/app/me-context";
import { SettingsTabs } from "../../src/components/app/settings-tabs";
import { useSignUpSearch } from "../../src/lib/referral";
import { Route as EnglishPrivacy } from "../../src/routes/en.privacy";
import { Route as EnglishTerms } from "../../src/routes/en.terms";
import { Route as GermanPrivacy } from "../../src/routes/privacy";
import { Route as GermanTerms } from "../../src/routes/terms";
import { messages as english } from "../../src/locales/en/messages.po";
import { ConsentManagerProvider } from "../../src/providers/consent-provider";

/**
 * What a visitor and a customer can read of the referral programme follows `REFERRALS_ENABLED`, which the root route's loader reads: the settings tab,
 * the code in the sign-up link, and the sections of the privacy policy and the terms (German and English) that describe the commission. Off, nothing of
 * it is shown; the terms keep their numbered section and say that there is no programme.
 */

const i18n = setupI18n({ locale: "de", messages: { de: {} } });
const i18nEnglish = setupI18n({ locale: "en", messages: { en: english } });
const CODE = "abcdefghij";
const FLAGS = { agentAccess: { enabled: false, origin: "" }, paidPlansOnSale: true, topicPagesIndexed: false };
const owner = { name: "Max", organizationId: "org_1", orgRole: "owner", userId: "u1" };

/** Renders `node` in a router whose root has the loader the app's root has, at `path`. */
const render = async (node: ReactNode, referralsEnabled: boolean | undefined, path = "/", locale: "de" | "en" = "de"): Promise<string> => {
    const root = createRootRoute({
        component: () => node,
        ...(referralsEnabled === undefined ? {} : { loader: () => ({ ...FLAGS, referralsEnabled }) }),
    });
    const router = createRouter({
        history: createMemoryHistory({ initialEntries: [path] }),
        routeTree: root.addChildren([createRoute({ getParentRoute: () => root, path: "/" })]),
    });

    await router.load();

    return renderToString(
        createElement(
            I18nProvider,
            { i18n: locale === "en" ? i18nEnglish : i18n },
            createElement(ConsentManagerProvider, undefined, createElement(RouterProvider, { router })),
        ),
    );
};

const Probe = (): ReactNode => JSON.stringify(useSignUpSearch() ?? null);

const page = (route: { options: { component?: unknown } }): ReactNode => createElement(route.options.component as () => ReactNode);

describe("the settings tab", () => {
    const tabs = (): ReactNode => createElement(MeProvider, { value: owner }, createElement(SettingsTabs));

    it("is not offered while the switch is off, even with the paid plans on sale", async () => {
        expect(await render(tabs(), false)).not.toContain('href="/settings/referrals"');
    });

    it("is offered to the roles that may use it while the switch is on", async () => {
        expect(await render(tabs(), true)).toContain('href="/settings/referrals"');
    });
});

describe("the code in the sign-up link", () => {
    it("is passed on only while the switch is on", async () => {
        expect(await render(createElement(Probe), true, `/?ref=${CODE}`)).toContain(CODE);

        for (const enabled of [false, undefined]) {
            expect(await render(createElement(Probe), enabled, `/?ref=${CODE}`)).not.toContain(CODE);
        }
    });
});

describe("the privacy policy and the terms", () => {
    it("describe the commission only while the switch is on", async () => {
        const german = [page(GermanPrivacy), page(GermanTerms)];
        const translated = [page(EnglishPrivacy), page(EnglishTerms)];

        for (const enabled of [false, undefined]) {
            for (const node of german) {
                expect(await render(node, enabled)).not.toMatch(/Empfehlungslink|20 %\s*des Netto-Katalogpreises/u);
            }

            for (const node of translated) {
                expect(await render(node, enabled, "/", "en")).not.toMatch(/referral link|20 % of the net catalogue price/iu);
            }
        }

        expect(await render(german[0] as ReactNode, true)).toContain("Empfehlungslink");
        expect(await render(german[1] as ReactNode, true)).toContain("20 % des Netto-Katalogpreises");
        expect(await render(translated[0] as ReactNode, true, "/", "en")).toMatch(/referral link/iu);
        expect(await render(translated[1] as ReactNode, true, "/", "en")).toContain("20 % of the net catalogue price");
    });

    it("keep the numbered section of the terms when off, and say that there is no programme", async () => {
        expect(await render(page(GermanTerms), false)).toMatch(/§ 18 Empfehlungen[\s\S]*Es gibt zurzeit kein Empfehlungsprogramm/u);
        expect(await render(page(EnglishTerms), false, "/", "en")).toMatch(/Section 18 Referrals[\s\S]*There is currently no referral programme/u);
    });
});
