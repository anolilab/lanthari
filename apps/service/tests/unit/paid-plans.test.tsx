import { readdirSync, readFileSync } from "node:fs";

import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { lunoraTest } from "@lunora/testing";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { createElement, Fragment } from "react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { readPaidPlansOnSale } from "../../lunora/lib/paid-plans";
import * as payment from "../../lunora/payment/index";
import { PLANS } from "../../lunora/plans";
import * as referralLink from "../../lunora/referralLink";
import schema from "../../lunora/schema";
import { agentPage } from "../../src/components/agents/agent-content";
import { apiPage } from "../../src/components/agents/api-content";
import { PlansLink } from "../../src/components/app/plan-gate";
import { Channels } from "../../src/components/landing/channels";
import { Faq } from "../../src/components/landing/faq";
import { Features } from "../../src/components/landing/features";
import { Hero } from "../../src/components/landing/hero";
import { Plans } from "../../src/components/landing/pricing";
import { landingStructuredData } from "../../src/components/landing/structured-data";
import { messages as english } from "../../src/locales/en/messages.po";

/** While `PAID_PLANS_ENABLED` is not `1`: nobody can start a purchase, and no text offers one. */

const worker = vi.hoisted(() => ({ env: {} as Record<string, string> }));

vi.mock("cloudflare:workers", () => worker);

const i18nOf = { de: setupI18n({ locale: "de", messages: { de: {} } }), en: setupI18n({ locale: "en", messages: { en: english } }) };

/** The markup of `node` under a root route whose loader read the switch, which is how the pages get it. */
const render = async (node: ReactNode, paidPlansOnSale: boolean, locale: "de" | "en" = "de"): Promise<string> => {
    const root = createRootRoute({ component: () => node, loader: () => ({ paidPlansOnSale }) });
    const router = createRouter({ history: createMemoryHistory({ initialEntries: ["/"] }), routeTree: root.addChildren([createRoute({ getParentRoute: () => root, path: "/" })]) });

    await router.load();

    return renderToStaticMarkup(createElement(I18nProvider, { i18n: i18nOf[locale] }, createElement(RouterProvider, { router })));
};

const textOf = (html: string): string => html.replaceAll(/<[^>]*>/gu, " ").replaceAll(/\s+/gu, " ");

afterEach(() => {
    worker.env = {};
});

describe("the switch", () => {
    it("is on for 1 only", async () => {
        for (const [value, on] of [[undefined, false], ["", false], ["0", false], ["true", false], ["1", true]] as const) {
            expect(await readPaidPlansOnSale({ env: { PAID_PLANS_ENABLED: value } }), String(value)).toBe(on);
        }
    });

    it("is not set in the configuration that is deployed", () => {
        expect(readFileSync(new URL("../../wrangler.jsonc", import.meta.url), "utf8")).not.toContain("PAID_PLANS_ENABLED");
    });
});

describe("the server", () => {
    const owner = { activeOrganizationId: "org_a", orgId: "org_a", orgRole: "owner", userId: "u_owner" };

    const inShard = async (shardKey: string, run: (t: ReturnType<ReturnType<typeof lunoraTest>["withIdentity"]>) => Promise<unknown>): Promise<unknown> => {
        const t = lunoraTest(schema, { shardKey });

        try {
            return await run(t.withIdentity(owner));
        } finally {
            t.close();
        }
    };

    it("refuses a checkout of every priced plan to an owner, and takes no hold", async () => {
        for (const { priceId } of PLANS.filter((plan) => plan.priceId !== undefined)) {
            const t = lunoraTest(schema, { shardKey: "__root__" });

            await expect(t.withIdentity(owner).action(payment.checkout as never, { priceId } as never)).rejects.toMatchObject({ code: "UNPROCESSABLE", message: "the paid plans are not on sale yet" });
            expect(await t.run((ctx) => ctx.db.query("checkout_holds").collect())).toHaveLength(0);
            t.close();
        }
    });

    it("gets as far as the price once they are on sale", async () => {
        worker.env = { PAID_PLANS_ENABLED: "1" };

        await expect(inShard("__root__", (t) => t.action(payment.checkout as never, { priceId: "prod_unknown" } as never))).rejects.toMatchObject({ message: expect.stringContaining("unknown price") });
    });

    it("makes no new referral link", async () => {
        worker.env = { REFERRALS_ENABLED: "1" };

        await expect(inShard("org_a", (t) => t.mutation(referralLink.request, {}))).rejects.toMatchObject({ code: "UNPROCESSABLE", message: "the referral programme starts with the paid plans" });
    });
});

describe("the start page", () => {
    it("offers a button for Free alone, and the two paid plans as coming later with a planned price", async () => {
        const html = await render(createElement(Plans), false);
        const text = textOf(html);

        expect(html.match(/href="\/auth\/sign-up"/gu)).toHaveLength(1);
        expect(text).toContain("Kostenlos starten");
        expect(text).not.toMatch(/Pro wählen|Agency wählen|Monatlich kündbar|Mindestlaufzeit/u);
        expect(text.match(/Kommt später/gu)).toHaveLength(2);
        expect(text.match(/Geplanter Preis, netto/gu)).toHaveLength(2);
        expect(text).toContain("einmal 14 Tage kostenlos testen");
    });

    it("has all three buttons once they are on sale, and no word of later", async () => {
        const html = await render(createElement(Fragment, undefined, ...[Hero, Features, Channels, Plans, Faq].map((section) => createElement(section))), true);

        expect(html).toContain("Agency wählen");
        expect(textOf(html)).not.toMatch(/später|geplante|noch nicht buch/iu);
    });

    it("says in every section that names a paid plan that none can be bought, in both languages", async () => {
        for (const section of [Hero, Features, Channels, Plans, Faq]) {
            expect(textOf(await render(createElement(section), false))).toMatch(/später/u);

            const text = textOf(await render(createElement(section), false, "en"));

            expect(text).toMatch(/later/u);
            expect(text).not.toMatch(/später|buchen|kostenlos/u);
        }
    });

    it("promises neither the mails nor the API of a paid plan in the hero", async () => {
        const text = textOf(await render(createElement(Hero), false));

        expect(text).toContain("Alarme, die jede neue Beobachtung nennen, gehören zu Pro und Agency, die später kommen.");
        expect(text).not.toMatch(/in Pro und Agency eine Mail, sobald|startet den Check über die API/u);
    });

    it("gives search engines the free offer only, and the answer the page shows", () => {
        const [software, faq] = landingStructuredData(i18nOf.de, "x", false).map(({ children }) => JSON.parse(children) as Record<string, unknown>);

        expect(software?.["offers"]).toStrictEqual([{ "@type": "Offer", name: "Free", price: "0", priceCurrency: "EUR" }]);
        expect(JSON.stringify(faq)).toContain("Pro und Agency kommen später");
        expect((JSON.parse(landingStructuredData(i18nOf.de, "x", true)[0]!.children) as { offers: unknown[] }).offers).toHaveLength(PLANS.length);
    });
});

describe("the other pages that name a paid plan", () => {
    it("say it on the agent page and the API page", () => {
        for (const page of [agentPage, apiPage]) {
            const at = (paidPlansOnSale: boolean): string => JSON.stringify(page({ i18n: i18nOf.de, locale: "de", origin: "https://app.example", paidPlansOnSale }));

            expect(at(false)).toContain("Pro und Agency kommen später");
            expect(at(true)).not.toContain("Pro und Agency kommen später");
        }
    });

    it("say it above the way to the plans in the app", async () => {
        expect(await render(createElement(PlansLink), false)).toContain("Pro und Agency lassen sich noch nicht buchen.");
        expect(await render(createElement(PlansLink), true)).not.toContain("noch nicht buchen");
    });

    it("say it in every article that names Agency", () => {
        for (const folder of ["blog", "vergleich"]) {
            const base = new URL(`../../content/${folder}/`, import.meta.url);

            for (const file of readdirSync(base)) {
                const source = readFileSync(new URL(file, base), "utf8");

                expect(source.includes("<PaidPlansNote />"), file).toBe(source.includes("Agency"));
            }
        }
    });
});
