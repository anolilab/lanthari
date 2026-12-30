import { createHmac } from "node:crypto";

import { paymentsFromContext } from "@lunora/payment";
import { createCreemAdapter } from "@lunora/payment/creem";
import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { action, internalAction, v } from "#lunora/_generated/server.js";
import { entitlementsFromPlans, PLANS } from "../../lunora/plans";
import * as payment from "../../lunora/payment/index";
import schema from "../../lunora/schema";
import { CHECKOUT_COMPLETED, SUBSCRIPTION_PAID } from "../fixtures/creem-webhooks";

/**
 * The payment store and the billing functions on the root shard, against the guard of `.rls("required")`. The webhook route runs `ctx.payments.handleWebhook` in an action, whose
 * `ctx.db` is guarded like every other: the package's store reads and writes the `payment_*` tables through the unguarded writer it finds under that guard
 * (`lunoraDatabaseToPaymentDatabase`). A store the guard refused would not fail the route loudly in production: the provider would be answered 5xx and retry, and no subscription would
 * ever land. This runs the package's own `handleWebhook` with the app's entitlements over signed bodies of the provider's documentation, in the same kind of context, and reads the rows.
 *
 * What is not covered: `payment.processWebhook` itself (an action that needs the Worker's `.payment()` wiring, which the in-memory harness does not have: its `ctx.payments` is a stub that throws), and the provider's
 * real signature header beyond the HMAC of the documented algorithm (`tests/integration/referral-creem-live.test.ts` runs the live route and needs a stack).
 */

vi.mock("cloudflare:workers", () => ({ env: {} }));

const ROOT = "__root__";
const SECRET = "whsec_test";
const REFERRED = "org_referred";
const START = Date.UTC(2024, 9, 12, 12);
const PRO = PLANS.find((plan) => plan.id === "pro")!;
const DOCUMENTED_PRODUCT = "prod_d1AY2Sadk9YAvLI0pj97f";

/** What `createCheckout` sent to the provider last: its `metadata` comes back on every event of the purchase. */
let sent: { metadata?: Record<string, unknown> } | undefined;

const adapter = createCreemAdapter({
    client: () => ({
        checkouts: {
            create: async (input: { metadata?: Record<string, unknown> }) => {
                sent = input;

                return { checkoutUrl: "https://checkout.example/ch_1", id: "ch_1" };
            },
        },
        customers: { create: async () => ({ id: "cust_1" }) },
        subscriptions: {},
    }) as never,
    webhookSecret: SECRET,
});

let opened: { close: () => void }[] = [];

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(START);
});

afterEach(() => {
    for (const t of opened) {
        t.close();
    }

    opened = [];
    sent = undefined;
    vi.useRealTimers();
});

const root = () => {
    const t = lunoraTest(schema, { shardKey: ROOT });

    opened.push(t);

    return t;
};

/** The body as the provider sends it, with the purchase's own `metadata` and the catalog's id for the documented product. */
const body = (payload: Record<string, unknown>, metadata: Record<string, unknown>): string => {
    const text = JSON.stringify(payload);
    const parsed = JSON.parse(text) as { object: { metadata?: Record<string, unknown> } };

    if (parsed.object.metadata !== undefined) {
        Object.assign(parsed.object.metadata, metadata);
    }

    return JSON.stringify(parsed).replaceAll(DOCUMENTED_PRODUCT, PRO.priceId!);
};

const sign = (text: string): string => createHmac("sha256", SECRET).update(text).digest("hex");

const paymentsOf = (ctx: { db: unknown }) =>
    paymentsFromContext({ auth: { userId: null }, db: ctx.db as never }, { adapter, authorize: (referenceId) => referenceId.trim() !== "", entitlements: entitlementsFromPlans(PLANS) } as never);

/** What `payment.checkout` does with the package: a checkout for the organisation, which records the token its events are checked against. */
const start = action.input({}).action(async ({ ctx }) => {
    await paymentsOf(ctx).createCheckout({ email: "owner@example.com", idempotencyKey: "hold_1", mode: "subscription", priceId: PRO.priceId!, referenceId: REFERRED, successUrl: "https://app.example/billing" });

    return null;
});

/** What `payment.processWebhook` does with the package: the same call, in an action, over the context's own `ctx.db`. */
const receive = internalAction.input({ body: v.string(), signature: v.string() }).action(async ({ args, ctx }): Promise<{ applied?: boolean; referenceId?: string; status: number }> => {
    const response = await paymentsOf(ctx).handleWebhook(new Request("https://internal/payment/webhook", { body: args.body, headers: { "creem-signature": args.signature }, method: "POST" }));

    return { ...((await response.json()) as { applied?: boolean; referenceId?: string }), status: response.status };
});

/** A public door onto `receive`, because the harness only enters internal functions through another function. */
const door = action.input({ body: v.string(), signature: v.string() }).action(async ({ args, ctx }) => ctx.runAction(receive, args));

const deliver = (t: ReturnType<typeof root>, text: string, signature = sign(text)) => t.action(door, { body: text, signature });
const rows = <Name extends "payment_customers" | "payment_events" | "payment_subscriptions">(t: ReturnType<typeof root>, table: Name) => t.run((ctx) => ctx.db.query(table).collect());

describe("a signed delivery through the package's store, in an action of the root shard", () => {
    it("books the checkout and the subscription as rows the billing reads then see, and the event once however often it is delivered", async () => {
        const t = root();

        await t.action(start, {});
        expect(sent?.metadata).toMatchObject({ checkoutToken: expect.any(String), referenceId: REFERRED });

        const checkout = body(CHECKOUT_COMPLETED, sent!.metadata!);
        const subscription = body(SUBSCRIPTION_PAID, sent!.metadata!);

        expect(await deliver(t, checkout)).toMatchObject({ status: 200 });

        const events = await rows(t, "payment_events");

        expect(events.length).toBeGreaterThan(0);

        expect(await deliver(t, subscription)).toMatchObject({ referenceId: REFERRED, status: 200 });

        const subscriptions = await rows(t, "payment_subscriptions");

        expect(subscriptions).toHaveLength(1);
        expect(subscriptions[0]).toMatchObject({ provider: "creem", referenceId: REFERRED, state: "active" });
        expect(subscriptions[0]!["priceId"]).toBe(PRO.priceId);

        // A second delivery of either body is the provider's retry: no second event, no second subscription.
        const before = (await rows(t, "payment_events")).length;

        await deliver(t, checkout);
        await deliver(t, subscription);

        expect((await rows(t, "payment_events")).length).toBe(before);
        expect(await rows(t, "payment_subscriptions")).toHaveLength(1);

        // The function the billing screen reads the row through, as the organisation's owner (a policy-governed read of the row the store wrote).
        const mine = (await t
            .withIdentity({ activeOrganizationId: REFERRED, orgId: REFERRED, orgRole: "owner", userId: "u_owner" })
            .query(payment.mySubscriptions, {})) as { providerSubscriptionId: string; referenceId: string; state: string }[];

        expect(mine.map((row) => [row.referenceId, row.state])).toEqual([[REFERRED, "active"]]);
    });

    it("gives a purchase to no organisation when its buyer named one, with no checkout or with a made-up token", async () => {
        const t = root();

        for (const metadata of [{ referenceId: REFERRED }, { checkoutToken: "made-up", referenceId: REFERRED }]) {
            expect(await deliver(t, body(CHECKOUT_COMPLETED, metadata))).not.toHaveProperty("referenceId");
            expect(await deliver(t, body(SUBSCRIPTION_PAID, metadata))).not.toHaveProperty("referenceId");
        }

        expect((await rows(t, "payment_subscriptions")).filter((row) => row["referenceId"] === REFERRED)).toHaveLength(0);
    });

    it("refuses a body with a wrong signature and writes no row", async () => {
        const t = root();
        const text = body(SUBSCRIPTION_PAID, { referenceId: REFERRED });
        const outcome = await deliver(t, text, sign(`${text} `)).catch((error: unknown) => ({ error: String(error) }));

        expect(JSON.stringify(outcome)).toMatch(/error|"status":4/);
        expect(await rows(t, "payment_subscriptions")).toHaveLength(0);
        expect(await rows(t, "payment_events")).toHaveLength(0);
    });
});
