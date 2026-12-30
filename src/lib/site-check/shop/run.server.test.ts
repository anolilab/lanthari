/* eslint-disable no-secrets/no-secrets -- sample markup, not secrets */
import { afterEach, describe, expect, it, vi } from "vitest";

import type { HttpScan } from "@/lib/site-check/http-types";
import { pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import { FULL_ANSWERS, html } from "@/lib/site-check/rules/shop/fixtures";
import registeredShopRules from "@/lib/site-check/rules/shop/registry";
import { UNKNOWN_ANSWERS } from "@/lib/site-check/shop/answers";
import { runShopChecks, SHOP_BUDGET_MS } from "@/lib/site-check/shop/run.server";
import { resolve, transportFor } from "@/lib/site-check/shop/transport-fixture";
import type { Finding } from "@/lib/site-check/types";

/** The rules every site is measured by. The Swiss rule (`onlyIn`) runs only for a Swiss site with its country's rules on and is held to its own tests in `switzerland.test.ts`. */
const shopRules = registeredShopRules.filter((rule) => rule.onlyIn === undefined);

/** Nothing here touches the network: the fake transport answers, and a table stands in for DNS. */

const WITHDRAWAL_LINK = '<a href="/widerruf">Widerrufsbelehrung</a>';

/** A start page with a cart link, an add-to-cart button and a price: a shop. The footer links are the test's choice. */
const shopStart = (footer: string): HttpScan =>
    scan([
        pageAt(
            "/",
            html(
                "Beispiel Shop",
                `<header><nav><a href="/warenkorb">Warenkorb</a></nav></header><main><h1>Beispiel Shop</h1><p>Kaffee 12,90 €</p><button type="submit">In den Warenkorb</button></main><footer>${footer}</footer>`,
            ),
        ),
    ]);

const WITHDRAWAL_PAGE = "<h1>Widerrufsbelehrung</h1><p>Der Kunde kann diesen Vertrag widerrufen, binnen vierzehn Tagen ohne Angabe von Gründen.</p>";

const byRule = (findings: Finding[], id: string): Finding[] => findings.filter((finding) => finding.ruleId === id);

describe("runShopChecks", () => {
    it("reads the linked withdrawal page and reports nothing about the withdrawal information when it is there", async () => {
        const { calls, transport } = transportFor({ "https://example.test/widerruf": { body: html("Widerruf", WITHDRAWAL_PAGE) } });
        const findings = await runShopChecks(shopStart(WITHDRAWAL_LINK), FULL_ANSWERS, { resolve, transport });

        expect(calls).toStrictEqual(["GET https://example.test/widerruf"]);
        expect(byRule(findings, "shop-withdrawal-page-missing")).toStrictEqual([]);
        expect(byRule(findings, "shop-withdrawal-period-missing")).toStrictEqual([]);
    });

    it("reports a withdrawal page without the period, from the page it loaded", async () => {
        const { transport } = transportFor({
            "https://example.test/widerruf": { body: html("Widerruf", "<h1>Widerrufsbelehrung</h1><p>Der Kunde kann diesen Vertrag widerrufen.</p>") },
        });
        const findings = await runShopChecks(shopStart(WITHDRAWAL_LINK), FULL_ANSWERS, { resolve, transport });

        expect(byRule(findings, "shop-withdrawal-period-missing")[0]).toMatchObject({
            state: "not-found-by-text-search",
            values: { url: "https://example.test/widerruf" },
        });
    });

    it("reports missing withdrawal information when the site has none, as a result of the text search", async () => {
        const { transport } = transportFor({});
        const findings = await runShopChecks(shopStart('<a href="/impressum">Impressum</a>'), FULL_ANSWERS, { resolve, transport });

        expect(byRule(findings, "shop-withdrawal-page-missing")[0]).toMatchObject({ group: "shop", state: "not-found-by-text-search" });
    });

    it("does not load a thing for a site that does not look like a shop, and every rule is not applicable with no-shop", async () => {
        const { calls, transport } = transportFor({});
        const brochure = scan([
            pageAt("/", html("Agentur", `<main><h1>Agentur</h1><p>Stundensatz 90,00 € pro Stunde.</p></main><footer>${WITHDRAWAL_LINK}</footer>`)),
        ]);
        const findings = await runShopChecks(brochure, { ...FULL_ANSWERS, concludesOnline: "unknown" }, { resolve, transport });

        expect(calls).toStrictEqual([]);
        expect(findings).toHaveLength(shopRules.length);
        expect(findings.every((finding) => finding.state === "not-applicable" && finding.values.reason === "no-shop")).toBe(true);
    });

    it("reports the checkout rules as not tested because no checkout is captured, never as clean", async () => {
        const { transport } = transportFor({ "https://example.test/widerruf": { body: html("Widerruf", WITHDRAWAL_PAGE) } });
        const findings = await runShopChecks(shopStart(WITHDRAWAL_LINK), FULL_ANSWERS, { resolve, transport });

        expect(byRule(findings, "shop-order-button-vague")[0]).toMatchObject({ state: "not-tested", values: { reason: "no-checkout-capture" } });
    });

    it("runs with the answers of an owner who answered nothing", async () => {
        const { transport } = transportFor({ "https://example.test/widerruf": { body: html("Widerruf", WITHDRAWAL_PAGE) } });
        const findings = await runShopChecks(shopStart(WITHDRAWAL_LINK), UNKNOWN_ANSWERS, { resolve, transport });

        expect(findings).not.toHaveLength(0);
    });
});

describe("a start page that did not load", () => {
    it("gives every rule not-tested with the reason of the failed request, and loads nothing", async () => {
        const { calls, transport } = transportFor({});
        const failed = scan([], { incomplete: [{ reason: "timeout", role: "start", url: "https://example.test/" }] });
        const findings = await runShopChecks(failed, FULL_ANSWERS, { resolve, transport });

        expect(calls).toStrictEqual([]);
        expect(findings).toHaveLength(shopRules.length);
        expect(findings.every((finding) => finding.state === "not-tested" && finding.values.reason === "timeout")).toBe(true);
    });

    it("does not throw for a scan with no pages at all, and for a start page with an error status", async () => {
        const { transport } = transportFor({});
        const empty = await runShopChecks(scan([]), FULL_ANSWERS, { resolve, transport });
        const errored = await runShopChecks(scan([pageAt("/", "<p>Bad gateway</p>", { status: 502 })]), FULL_ANSWERS, { resolve, transport });

        for (const findings of [empty, errored]) {
            expect(findings).toHaveLength(shopRules.length);
            expect(findings.every((finding) => finding.state === "not-tested" && finding.values.reason === "start-page")).toBe(true);
        }
    });
});

describe("the budget", () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    /** The loader gets the withdrawal page, which never answers. All other pages answer at once. */
    const slowWithdrawal = (): ReturnType<typeof transportFor> => transportFor({}, ["https://example.test/widerruf"]);

    const start = async (budgetMs?: number): Promise<{ result: () => Finding[] | undefined }> => {
        const { transport } = slowWithdrawal();
        let result: Finding[] | undefined;

        const run = async (): Promise<void> => {
            result = await runShopChecks(shopStart(WITHDRAWAL_LINK), FULL_ANSWERS, { ...(budgetMs !== undefined && { budgetMs }), resolve, transport });
        };

        void run();

        await vi.advanceTimersByTimeAsync(0);

        return { result: () => result };
    };

    it("ends a load that does not finish at 15 seconds, and the rules that needed the page are not tested with deadline", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

        const { result } = await start();

        await vi.advanceTimersByTimeAsync(SHOP_BUDGET_MS - 1);

        expect(result()).toBeUndefined();

        await vi.advanceTimersByTimeAsync(1);

        const findings = result();

        expect(findings).toBeDefined();

        // An empty result here would read as a clean one.
        expect(byRule(findings ?? [], "shop-withdrawal-period-missing")).toHaveLength(1);
        expect(byRule(findings ?? [], "shop-withdrawal-period-missing")[0]).toMatchObject({ state: "not-tested" });
        expect(byRule(findings ?? [], "shop-withdrawal-period-missing")[0]?.values.reason).toBe("deadline");
        expect(byRule(findings ?? [], "shop-withdrawal-form-missing")[0]).toMatchObject({ state: "not-tested" });
    });

    it("does not let a caller raise the budget above 15 seconds", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

        const { result } = await start(120_000);

        await vi.advanceTimersByTimeAsync(SHOP_BUDGET_MS);

        expect(result()).toBeDefined();
    });

    it("takes a shorter budget when the caller asks for one", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

        const { result } = await start(2000);

        await vi.advanceTimersByTimeAsync(1999);

        expect(result()).toBeUndefined();

        await vi.advanceTimersByTimeAsync(1);

        expect(result()).toBeDefined();
    });
});
