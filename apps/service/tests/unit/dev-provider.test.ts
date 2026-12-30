import { DatabaseSync } from "node:sqlite";

import type { D1DatabaseLike, D1PreparedStatementLike } from "@lunora/d1";
import type { WebhookAction } from "@lunora/payment";
import { describe, expect, it } from "vitest";

import type { DevPaymentEnv, Emit } from "../../lunora/payment/dev-provider";
import { createDevPaymentAdapter, handleDevPaymentRequest, isDevPayments } from "../../lunora/payment/dev-provider";

/** The D1 calls the provider makes, on Node's own SQLite. */
const memoryD1 = (): D1DatabaseLike => {
    const sqlite = new DatabaseSync(":memory:");
    const statement = (sql: string, values: unknown[] = []): D1PreparedStatementLike => {
        const run = () => sqlite.prepare(sql);
        const args = values as (null | number | string)[];

        return {
            all: async <T,>() => ({ results: run().all(...args) as T[], success: true }),
            bind: (...next: unknown[]) => statement(sql, next),
            first: async <T,>() => (run().get(...args) as T | undefined) ?? null,
            raw: async <T,>() => run().all(...args).map((row) => Object.values(row as object)) as T[][],
            run: async () => {
                run().run(...args);

                return { success: true };
            },
        };
    };

    return { prepare: (sql: string) => statement(sql), withSession: () => ({}) as ReturnType<D1DatabaseLike["withSession"]> };
};

const SECRET = "0123456789abcdef0123456789abcdef";
const BASE = "http://localhost:5173";
const devEnv = (overrides: Partial<DevPaymentEnv> = {}): DevPaymentEnv => {
    return { APP_BASE_URL: BASE, DB: memoryD1(), DEV_PAYMENT_SECRET: SECRET, PAYMENT_PROVIDER: "dev", WORKER_ENV: "development", ...overrides };
};

/** Collects the signed events and parses each one the way the webhook path does. */
const recorder = (env: DevPaymentEnv) => {
    const adapter = createDevPaymentAdapter(env);
    const actions: WebhookAction[] = [];
    const emit: Emit = async ({ body, headers }) => {
        actions.push(await adapter.parseWebhook({ headers: new Headers(headers), payload: body }));
    };

    return { actions, adapter, emit };
};

const form = (url: string, fields: Record<string, string>): Request => new Request(url, { body: new URLSearchParams(fields), method: "POST" });

describe("the dev payment provider refuses to run outside development", () => {
    it.each([{ WORKER_ENV: undefined }, { WORKER_ENV: "production" }, { WORKER_ENV: "preview" }, { PAYMENT_PROVIDER: undefined }, { PAYMENT_PROVIDER: "creem" }])(
        "with %o",
        async (overrides) => {
            const env = devEnv(overrides);

            expect(isDevPayments(env)).toBe(false);
            expect(() => createDevPaymentAdapter(env)).toThrow(/development/);

            const response = await handleDevPaymentRequest(new Request(`${BASE}/dev/checkout/x`), env, async () => {});

            expect(response.status).toBe(404);
        },
    );

    it("without a secret of its own", () => {
        expect(() => createDevPaymentAdapter(devEnv({ DEV_PAYMENT_SECRET: "short" }))).toThrow(/DEV_PAYMENT_SECRET/);
    });
});

describe("checkout", () => {
    it("pays through a signed subscription.active event and returns to the app", async () => {
        const env = devEnv();
        const { actions, adapter, emit } = recorder(env);
        const customer = await adapter.getOrCreateCustomer({ referenceId: "org_1" });
        const { url } = await adapter.createCheckout({
            customerId: customer?.id,
            idempotencyKey: "hold-1",
            mode: "subscription",
            priceId: "prod_agency",
            referenceId: "org_1",
            successUrl: `${BASE}/settings/billing?checkout=success`,
        });
        const again = await adapter.createCheckout({ idempotencyKey: "hold-1", mode: "subscription", priceId: "prod_agency", referenceId: "org_1", successUrl: BASE });

        expect(again.url).toBe(url);
        expect(await (await handleDevPaymentRequest(new Request(url), env, emit)).text()).toContain("Bezahlen");

        const paid = await handleDevPaymentRequest(form(url, { action: "pay" }), env, emit);

        expect(paid.status).toBe(303);
        expect(paid.headers.get("location")).toBe(`${BASE}/settings/billing?checkout=success`);
        expect(actions).toMatchObject([{ customerId: customer?.id, priceId: "prod_agency", provider: "creem", referenceId: "org_1", type: "subscription.active" }]);
        await expect(adapter.getSubscriptionStatus(actions[0]?.subscriptionId ?? "")).resolves.toMatchObject({ state: "active" });

        // A paid checkout pays once.
        await handleDevPaymentRequest(form(url, { action: "pay" }), env, emit);

        expect(actions).toHaveLength(1);
    });

    it("never sends the customer to another origin", async () => {
        const env = devEnv();
        const { adapter, emit } = recorder(env);
        const { url } = await adapter.createCheckout({ cancelUrl: "https://evil.example/", mode: "subscription", priceId: "prod_pro", referenceId: "org_1", successUrl: BASE });
        const response = await handleDevPaymentRequest(form(url, { action: "cancel" }), env, emit);

        expect(response.headers.get("location")).toBe(BASE);
    });
});

describe("the portal", () => {
    const subscribed = async () => {
        const env = devEnv();
        const tools = recorder(env);
        const { url } = await tools.adapter.createCheckout({ customerId: "dev_cus_org_1", mode: "subscription", priceId: "prod_pro", referenceId: "org_1", successUrl: BASE });

        await handleDevPaymentRequest(form(url, { action: "pay" }), env, tools.emit);

        const portal = await tools.adapter.createPortalSession({ customerId: "dev_cus_org_1", referenceId: "org_1", returnUrl: `${BASE}/settings/billing` });
        const subscription = tools.actions[0]?.subscriptionId ?? "";
        const sig = new URL(portal.url).searchParams.get("sig") ?? "";

        return { ...tools, env, portal, press: async (action: string, extra: Record<string, string> = {}) => handleDevPaymentRequest(form(portal.url, { action, sig, subscription, ...extra }), env, tools.emit), subscription };
    };

    it("sends past_due, active again, a plan change and the cancellation as a provider would", async () => {
        const { actions, adapter, press, subscription } = await subscribed();

        await press("payment-fails");
        await press("renew");
        await press("change-plan", { price: "prod_agency" });
        await press("cancel-at-end");
        await press("cancel-now");

        expect(actions.map((action) => action.type)).toStrictEqual([
            "subscription.active",
            "subscription.past_due",
            "subscription.active",
            "subscription.updated",
            "subscription.updated",
            "subscription.canceled",
        ]);
        expect(actions[3]).toMatchObject({ priceId: "prod_agency" });
        expect(actions[4]).toMatchObject({ cancelAtPeriodEnd: true });
        await expect(adapter.getSubscriptionStatus(subscription)).resolves.toMatchObject({ state: "canceled" });
    });

    it("answers 404 to a portal link without its signature", async () => {
        const { env, emit, portal } = await subscribed();
        const unsigned = new URL(portal.url);

        unsigned.searchParams.set("sig", "0".repeat(64));

        expect((await handleDevPaymentRequest(new Request(unsigned), env, emit)).status).toBe(404);
    });

    it("refuses an event that is not signed with the dev secret", async () => {
        const { adapter } = recorder(devEnv());

        await expect(adapter.parseWebhook({ headers: new Headers({ "webhook-signature": "0".repeat(64) }), payload: "{}" })).rejects.toMatchObject({ code: "WEBHOOK_SIGNATURE_INVALID" });
    });
});
