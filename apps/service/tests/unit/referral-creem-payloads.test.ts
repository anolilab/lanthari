import { createHmac } from "node:crypto";

import { createCreemAdapter } from "@lunora/payment/creem";
import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PaymentFact } from "../../lunora/lib/referral-events";
import { paymentFact } from "../../lunora/lib/referral-events";
import { PLANS } from "../../lunora/plans";
import * as referrals from "../../lunora/referrals";
import schema from "../../lunora/schema";
import { CHECKOUT_COMPLETED, DISPUTE_CREATED, REFUND_CREATED, SUBSCRIPTION_PAID } from "../fixtures/creem-webhooks";

/*
 * The commission ledger against the payment provider's own webhook bodies (`tests/fixtures/creem-webhooks.ts`, word for word from
 * its documentation). Each body takes the way a real delivery takes in `payment:processWebhook`: the package checks the signature
 * and parses the event (`createCreemAdapter(...).parseWebhook`), then `paymentFact` reads the ledger's facts from the body, then
 * `referrals.recordPayment` books them. `processWebhook` itself is an action that needs the worker's payment wiring, so the live
 * run of the same bodies through the route is `tests/integration/referral-creem-live.test.ts`.
 */

const ROOT = "__root__";
const REFERRER = "org_referrer";
const REFERRED = "org_referred";
const SECRET = "whsec_test";
const START = Date.UTC(2024, 9, 12, 12);
const PRO = PLANS.find((plan) => plan.id === "pro")!;
const KEY = { DATA_ENCRYPTION_KEY: "k".repeat(40), REFERRALS_ENABLED: "1" };
/** The product id of the documentation's samples, and the id the catalog knows the Pro plan by. */
const DOCUMENTED_PRODUCT = "prod_d1AY2Sadk9YAvLI0pj97f";

const adapter = createCreemAdapter({ client: () => ({ checkouts: {}, customers: {}, subscriptions: {} }), webhookSecret: SECRET });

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
    vi.useRealTimers();
});

const root = () => {
    const t = lunoraTest(schema, { env: KEY, shardKey: ROOT });

    opened.push(t);

    return t;
};

type Root = ReturnType<typeof root>;

/** The body as the provider sends it and, when asked for, with the catalog's product id for the documented one. */
const body = (payload: Record<string, unknown>, options: { catalogProduct?: boolean } = {}): string => {
    const text = JSON.stringify(payload);

    return options.catalogProduct === true ? text.replaceAll(DOCUMENTED_PRODUCT, PRO.priceId!) : text;
};

const sign = (text: string): string => createHmac("sha256", SECRET).update(text).digest("hex");

/** What the package does first with a delivery: verify the signature and parse the event. */
const parse = (text: string) => adapter.parseWebhook({ headers: new Headers({ "creem-signature": sign(text) }), payload: text });

/** A delivery: the package accepts it, the ledger reads its facts and books them. */
const deliver = async (t: Root, text: string): Promise<{ fact: PaymentFact | undefined; outcome: string | undefined }> => {
    await parse(text);

    const fact = paymentFact("creem", text, Date.now());

    if (fact === undefined) {
        return { fact, outcome: undefined };
    }

    const { customerEmail: _email, ...booking } = fact;
    const result = await t.run((ctx) => ctx.runMutation(referrals.recordPayment, { ...booking, provider: "creem" }));

    return { fact, outcome: result.outcome };
};

const earned = async (t: Root): Promise<number> =>
    (
        await t.run((ctx) =>
            ctx.db
                .query("referral_codes")
                .withIndex("byOrg", (q) => q.eq("organizationId", REFERRER))
                .first(),
        )
    )!.earnedMinor;

/** A referrer with a code and a referred organisation, and the subscription row the package stores for it after the first events. */
const referred = async (t: Root, subscriptionId: string) => {
    const { code } = await t.run((ctx) => ctx.runMutation(referrals.register, { hosts: ["referrer.example.de"], organizationId: REFERRER }));

    await t.run((ctx) => ctx.runMutation(referrals.attribute, { code: code!, organizationId: REFERRED }));
    await t.run((ctx) =>
        ctx.db.insert("payment_subscriptions", {
            cancelAtPeriodEnd: false,
            createdAt: START,
            priceId: PRO.priceId,
            provider: "creem",
            providerSubscriptionId: subscriptionId,
            quantity: 1,
            referenceId: REFERRED,
            state: "active",
            updatedAt: START,
        } as never),
    );
};

describe("the documented webhook bodies", () => {
    it("are accepted by the package when signed, and the ledger reads the facts of each one from the documented fields", async () => {
        const checkout = body(CHECKOUT_COMPLETED);
        const renewal = body(SUBSCRIPTION_PAID);
        const refund = body(REFUND_CREATED);
        const dispute = body(DISPUTE_CREATED);

        for (const text of [checkout, renewal, refund, dispute]) {
            await expect(parse(text)).resolves.toBeDefined();
        }

        const at = 1_728_734_327_412;

        expect(paymentFact("creem", checkout, 1)).toStrictEqual({
            at,
            customerEmail: "customer@emaildomain",
            eventId: "evt_5WHHcZPv7VS0YUsberIuOz",
            kind: "paid",
            orderId: "ord_4aDwWXjMLpes4Kj4XqNnUA",
            periodStart: Date.parse("2024-10-12T11:58:38.000Z"),
            priceId: DOCUMENTED_PRODUCT,
            subscriptionId: "sub_6pC2lNB6joCRQIZ1aMrTpi",
            transactionId: "tran_5yMaWzAl3jxuGJMCOrYWwk",
        });
        expect(paymentFact("creem", renewal, 1)).toStrictEqual({
            at: 1_728_734_327_355,
            customerEmail: "customer@emaildomain",
            eventId: "evt_21mO1jWmU2QHe7u2oFV7y1",
            kind: "paid",
            orderId: "ord_4aDwWXjMLpes4Kj4XqNnUA",
            periodStart: Date.parse("2024-10-12T11:58:38.000Z"),
            priceId: DOCUMENTED_PRODUCT,
            subscriptionId: "sub_6pC2lNB6joCRQIZ1aMrTpi",
            transactionId: "tran_5yMaWzAl3jxuGJMCOrYWwk",
        });
        expect(paymentFact("creem", refund, 1)).toStrictEqual({
            at: 1_728_734_351_631,
            eventId: "evt_61eTsJHUgInFw2BQKhTiPV",
            kind: "refund",
            orderId: "ord_4aDwWXjMLpes4Kj4XqNnUA",
            paidMinor: 1210,
            refundMinor: 1210,
            subscriptionId: "sub_6pC2lNB6joCRQIZ1aMrTpi",
            transactionId: "tran_5yMaWzAl3jxuGJMCOrYWwk",
        });
        expect(paymentFact("creem", dispute, 1)).toStrictEqual({
            at: 1_750_941_264_812,
            eventId: "evt_6mfLDL7P0NYwYQqCrICvDH",
            kind: "chargeback",
            orderId: "ord_57bf8042UmG8fFypxZrfnj",
            subscriptionId: "sub_5sD6zM482uwOaEoyEUDDJs",
            transactionId: "tran_4Dk8CxWFdceRUQgMFhCCXX",
        });
    });

    it("book a first purchase once however many of its events arrive, then take the commission back on the refund", async () => {
        const t = root();

        await referred(t, "sub_6pC2lNB6joCRQIZ1aMrTpi");

        // checkout.completed and subscription.paid of the same payment name the same transaction, order and period start: one period
        expect((await deliver(t, body(CHECKOUT_COMPLETED, { catalogProduct: true }))).outcome).toBe("booked");
        expect((await deliver(t, body(SUBSCRIPTION_PAID, { catalogProduct: true }))).outcome).toBe("same-period");
        expect(await earned(t)).toBe(480);

        // the provider delivers an event again: nothing is booked twice
        expect((await deliver(t, body(CHECKOUT_COMPLETED, { catalogProduct: true }))).outcome).toBe("duplicate");
        expect(await earned(t)).toBe(480);

        // like the payments, the refund is booked for the organisation of the stored subscription; the transaction finds the period
        expect((await deliver(t, body(REFUND_CREATED))).outcome).toBe("booked");
        expect(await earned(t)).toBe(0);

        const rows = await t.run((ctx) => ctx.db.query("referral_commissions").collect());

        expect(rows.filter((row) => row.kind === "refund")).toMatchObject([{ amountMinor: -480, cause: "refund" }]);
        expect(rows.filter((row) => row.kind === "paid")).toMatchObject([{ amountMinor: 480, reversedMinor: 480, transactionId: "tran_5yMaWzAl3jxuGJMCOrYWwk" }]);
    });

    it("take back only the share a partial refund of the documented payment is of it", async () => {
        const t = root();

        await referred(t, "sub_6pC2lNB6joCRQIZ1aMrTpi");
        await deliver(t, body(CHECKOUT_COMPLETED, { catalogProduct: true }));

        // the documented refund gives back the whole 1210 of the payment; a copy with 363 of it (30 %) gives back 30 % of the commission
        const partial = JSON.parse(body(REFUND_CREATED)) as { object: { refund_amount: number } };

        partial.object.refund_amount = 363;

        const { fact, outcome } = await deliver(t, JSON.stringify(partial));

        expect(fact).toMatchObject({ paidMinor: 1210, refundMinor: 363 });
        expect(outcome).toBe("booked");
        expect(await earned(t)).toBe(336);

        const rows = await t.run((ctx) => ctx.db.query("referral_commissions").collect());

        expect(rows.filter((row) => row.kind === "refund")).toMatchObject([{ amountMinor: -144, cause: "refund" }]);
    });

    it("take the whole commission back when the refund and the payment are in different currencies", async () => {
        const t = root();

        await referred(t, "sub_6pC2lNB6joCRQIZ1aMrTpi");
        await deliver(t, body(CHECKOUT_COMPLETED, { catalogProduct: true }));

        const refund = JSON.parse(body(REFUND_CREATED)) as { object: { refund_amount: number; refund_currency: string } };

        refund.object.refund_amount = 363;
        refund.object.refund_currency = "USD";

        const { fact } = await deliver(t, JSON.stringify(refund));

        expect(fact?.refundMinor).toBeUndefined();
        expect(await earned(t)).toBe(0);
    });

    it("take the commission back on a dispute that names the payment's own transaction", async () => {
        const t = root();

        await referred(t, "sub_5sD6zM482uwOaEoyEUDDJs");

        // The dispute sample is of another customer's payment than the checkout sample, so its paid period is the renewal sample with that payment's ids.
        const renewal = JSON.parse(body(SUBSCRIPTION_PAID, { catalogProduct: true })) as { id: string; object: Record<string, unknown> & { last_transaction: Record<string, unknown> } };

        renewal.id = "evt_renewal_of_the_disputed_payment";
        renewal.object["id"] = "sub_5sD6zM482uwOaEoyEUDDJs";
        renewal.object["last_transaction_id"] = "tran_4Dk8CxWFdceRUQgMFhCCXX";
        renewal.object.last_transaction["id"] = "tran_4Dk8CxWFdceRUQgMFhCCXX";
        renewal.object.last_transaction["order"] = "ord_57bf8042UmG8fFypxZrfnj";
        renewal.object.last_transaction["subscription"] = "sub_5sD6zM482uwOaEoyEUDDJs";

        expect((await deliver(t, JSON.stringify(renewal))).outcome).toBe("booked");
        expect(await earned(t)).toBe(480);

        expect((await deliver(t, body(DISPUTE_CREATED))).outcome).toBe("booked");
        expect(await earned(t)).toBe(0);

        const rows = await t.run((ctx) => ctx.db.query("referral_commissions").collect());

        expect(rows.filter((row) => row.kind === "refund")).toMatchObject([{ amountMinor: -480, cause: "chargeback" }]);
        expect(rows.filter((row) => row.kind === "paid")).toMatchObject([{ reversedMinor: 480, transactionId: "tran_4Dk8CxWFdceRUQgMFhCCXX" }]);
    });

    it("earn nothing for a product the catalog does not know, and say so in the ledger instead of guessing a plan", async () => {
        const t = root();

        await referred(t, "sub_6pC2lNB6joCRQIZ1aMrTpi");

        expect((await deliver(t, body(CHECKOUT_COMPLETED))).outcome).toBe("no-plan");
        expect(await earned(t)).toBe(0);
    });
});
