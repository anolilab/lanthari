import { createHmac } from "node:crypto";

import { createCreemAdapter } from "@lunora/payment/creem";
import { resolveEntitlements } from "@lunora/payment";
import { describe, expect, it } from "vitest";

import { dropDuplicateSubscriptions, GRACE_MS, graceEndsAt, withGrace } from "../../lunora/lib/billing";
import { entitlementsFromPlans, PLANS } from "../../lunora/plans";

const SECRET = "whsec_test";
const adapter = createCreemAdapter({ client: () => ({ checkouts: {}, customers: {}, subscriptions: {} }), webhookSecret: SECRET });

const event = (eventType: string, object: Record<string, unknown>, id = "evt_1"): string => JSON.stringify({ created_at: 1_700_000_000_000, eventType, id, object });
const sign = (body: string, secret = SECRET): string => createHmac("sha256", secret).update(body).digest("hex");
const parse = (body: string, signature: string | undefined) => adapter.parseWebhook({ headers: new Headers(signature === undefined ? {} : { "creem-signature": signature }), payload: body });

const subscription = (status: string, extra: Record<string, unknown> = {}) => ({
    current_period_end_date: "2026-12-30T00:00:00.000Z",
    customer: { id: "cust_1" },
    id: "sub_1",
    metadata: { referenceId: "org_1" },
    product: { id: "prod_pro" },
    status,
    ...extra,
});

describe("Creem webhook (signed fixtures)", () => {
    it("accepts a correctly signed subscription event and names the organisation and plan", async () => {
        const body = event("subscription.active", subscription("active"));
        const parsed = await parse(body, sign(body));

        expect(parsed).toMatchObject({ eventId: "evt_1", priceId: "prod_pro", provider: "creem", referenceId: "org_1", subscriptionId: "sub_1" });
    });

    it("refuses a missing, wrong or tampered signature, and any webhook when no secret is configured", async () => {
        const body = event("subscription.active", subscription("active"));

        await expect(parse(body, undefined)).rejects.toMatchObject({ code: "WEBHOOK_SIGNATURE_INVALID" });
        await expect(parse(body, sign(body, "other-secret"))).rejects.toMatchObject({ code: "WEBHOOK_SIGNATURE_INVALID" });
        await expect(parse(`${body} `, sign(body))).rejects.toMatchObject({ code: "WEBHOOK_SIGNATURE_INVALID" });
        await expect(createCreemAdapter({ client: () => ({ checkouts: {}, customers: {}, subscriptions: {} }), webhookSecret: "" }).parseWebhook({ headers: new Headers({ "creem-signature": sign(body, "") }), payload: body })).rejects.toMatchObject({ code: "CONFIG_INVALID" });
    });

    it("maps the lifecycle events: past due, cancelled at period end, expired", async () => {
        const pastDue = event("subscription.past_due", subscription("past_due"));
        const scheduled = event("subscription.scheduled_cancel", subscription("scheduled_cancel", { canceled_at: "2026-12-01T00:00:00.000Z" }));
        const expired = event("subscription.expired", subscription("expired"));

        expect((await parse(pastDue, sign(pastDue))).type).toBe("subscription.past_due");
        expect(await parse(scheduled, sign(scheduled))).toMatchObject({ cancelAtPeriodEnd: true });
        expect((await parse(expired, sign(expired))).type).toBe("subscription.canceled");
    });
});

describe("billing rules", () => {
    const now = 1_800_000_000_000;
    const sub = (state: string, currentPeriodEnd?: number, updatedAt = now) =>
        ({ cancelAtPeriodEnd: false, createdAt: 1, currentPeriodEnd, id: "s", priceId: "prod_pro", provider: "creem", quantity: 1, referenceId: "org_1", state, updatedAt }) as never;
    const plansFor = (subscriptions: unknown[]): string[] => resolveEntitlements(entitlementsFromPlans(PLANS) as never, withGrace(subscriptions as never[], now) as never).plans;

    it("a failed payment keeps the plan until a week after the paid period ended, then drops to free", () => {
        expect(plansFor([sub("past_due", now - 1000)])).toEqual(["pro"]);
        expect(plansFor([sub("past_due", now - GRACE_MS + 1000)])).toEqual(["pro"]);
        expect(plansFor([sub("past_due", now - GRACE_MS - 1000)])).toEqual([]);
    });

    it("retries that rewrite the subscription do not extend the grace", () => {
        expect(plansFor([sub("past_due", now - GRACE_MS - 1000, now)])).toEqual([]);
    });

    it("without a period end from the provider there is no grace", () => {
        expect(plansFor([sub("past_due", undefined)])).toEqual([]);
    });

    it("cancellation at period end stays active until the provider ends it; a cancelled one has no plan", () => {
        expect(plansFor([sub("active")])).toEqual(["pro"]);
        expect(plansFor([sub("canceled")])).toEqual([]);
    });

    it("says when the soonest grace ends", () => {
        expect(graceEndsAt([sub("past_due", now - 1000), sub("past_due", now - 2000)], now)).toBe(now - 2000 + GRACE_MS);
        expect(graceEndsAt([sub("active")], now)).toBeUndefined();
        expect(graceEndsAt([sub("past_due", now - GRACE_MS - 1)], now)).toBeUndefined();
    });
});

describe("duplicate subscriptions", () => {
    const fake = (subscriptions: { createdAt: number; id: string; state: string }[]) => {
        const cancelled: string[] = [];

        return {
            cancelled,
            ctx: {
                payments: {
                    cancelSubscription: async (id: string, options: { atPeriodEnd: boolean }) => {
                        expect(options).toEqual({ atPeriodEnd: false });
                        cancelled.push(id);
                    },
                    listSubscriptions: async () => subscriptions,
                },
            },
        };
    };

    it("keeps the oldest live subscription and cancels every later one at once", async () => {
        const { cancelled, ctx } = fake([
            { createdAt: 30, id: "late", state: "active" },
            { createdAt: 10, id: "first", state: "active" },
            { createdAt: 20, id: "second", state: "past_due" },
        ]);

        await dropDuplicateSubscriptions(ctx, "org_1");

        expect(cancelled.sort()).toEqual(["late", "second"]);
    });

    it("leaves one subscription, and a cancelled one, alone", async () => {
        const { cancelled, ctx } = fake([
            { createdAt: 10, id: "old", state: "canceled" },
            { createdAt: 20, id: "now", state: "active" },
        ]);

        await dropDuplicateSubscriptions(ctx, "org_1");

        expect(cancelled).toEqual([]);
    });
});
