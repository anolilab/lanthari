import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { commissionOf, earnsAt, isCode, MIN_PAYOUT_MINOR, monthOf, newCode, normalizeIban, refundShareOf, windowEnd } from "../../lunora/lib/referral";
import { paymentFact } from "../../lunora/lib/referral-events";
import { seal } from "../../lunora/lib/secret-box";
import { PLANS } from "../../lunora/plans";
import * as referrals from "../../lunora/referrals";
import schema from "../../lunora/schema";

/** The referral programme: the link, the attribution, the ledger the payment webhook feeds, the payout list and the payout details. */

const ROOT = "__root__";
const DAY = 24 * 60 * 60 * 1000;
const START = Date.UTC(2026, 11, 1, 12);
const REFERRER = "org_referrer";
const REFERRED = "org_referred";
const PRO = PLANS.find((plan) => plan.id === "pro")!;
const KEY = { DATA_ENCRYPTION_KEY: "k".repeat(40), REFERRALS_ENABLED: "1" };
const owner = { activeOrganizationId: REFERRER, orgRole: "owner", userId: "u1" };
const admin = { activeOrganizationId: REFERRER, orgRole: "admin", userId: "u2" };
const platform = { appRole: "admin", userId: "admin_1" };

let opened: { close: () => void }[] = [];

const root = (env: Record<string, string> = KEY) => {
    const t = lunoraTest(schema, { env, shardKey: ROOT });

    opened.push(t);

    return t;
};

type Root = ReturnType<typeof root>;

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

const register = (t: Root, organizationId = REFERRER, hosts = ["referrer.example.de"]) => t.run((ctx) => ctx.runMutation(referrals.register, { hosts, organizationId }));
const codeOf = async (t: Root, organizationId = REFERRER) =>
    (await t.run((ctx) =>
        ctx.db
            .query("referral_codes")
            .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
            .first(),
    ))!;
const attribute = (t: Root, code: string, organizationId = REFERRED) => t.run((ctx) => ctx.runMutation(referrals.attribute, { code, organizationId }));
const ledger = (t: Root) => t.run((ctx) => ctx.db.query("referral_commissions").collect());

/** The whole answer of the ledger to a payment event: the outcome, and what the webhook needs to screen the referral next. */
const book = (t: Root, overrides: Record<string, unknown> = {}) =>
    t.run((ctx) =>
        ctx.runMutation(referrals.recordPayment, {
            at: Date.now(),
            eventId: `evt_${Math.random().toString(36).slice(2)}`,
            kind: "paid",
            priceId: PRO.priceId,
            provider: "creem",
            referenceId: REFERRED,
            subscriptionId: "sub_1",
            ...overrides,
        } as never),
    );

/** Only the outcome of {@link book}. */
const paid = async (t: Root, overrides: Record<string, unknown> = {}): Promise<{ outcome: string }> => ({ outcome: (await book(t, overrides)).outcome });

/** A referrer with a code and a referred organisation, ready for payments. */
const referred = async (t: Root) => {
    const { code } = await register(t);

    await attribute(t, code!);

    return code!;
};

describe("the rules", () => {
    it("20 % of the net catalog price, rounded to the minor unit", () => {
        expect(commissionOf(2400)).toBe(480);
        expect(commissionOf(6400)).toBe(1280);
        expect(commissionOf(999)).toBe(200);
        expect(commissionOf(0)).toBe(0);
    });

    it("the window is 12 calendar months from the first paid period, in UTC", () => {
        const first = Date.UTC(2026, 0, 31, 8);

        expect(windowEnd(first)).toBe(Date.UTC(2027, 0, 31, 8));
        expect(earnsAt(first, windowEnd(first) - 1)).toBe(true);
        expect(earnsAt(first, windowEnd(first))).toBe(false);
        expect(earnsAt(undefined, first)).toBe(true);
    });

    it("groups by UTC month", () => {
        expect(monthOf(Date.UTC(2026, 11, 31, 23, 59))).toBe("2026-12");
        expect(monthOf(Date.UTC(2027, 0, 1, 0, 0))).toBe("2027-01");
    });

    it("codes are 10 URL-safe characters and never repeat in practice", () => {
        const codes = new Set(Array.from({ length: 200 }, () => newCode()));

        expect(codes.size).toBe(200);
        expect([...codes].every((code) => isCode(code))).toBe(true);
        expect(isCode("short")).toBe(false);
        expect(isCode("has space!!")).toBe(false);
    });

    it("an IBAN needs the right check digits", () => {
        expect(normalizeIban("de89 3704 0044 0532 0130 00")).toBe("DE89370400440532013000");
        expect(normalizeIban("DE89370400440532013001")).toBeUndefined();
        expect(normalizeIban("not an iban")).toBeUndefined();
    });
});

describe("the payment facts in a verified webhook body", () => {
    const at = Date.UTC(2026, 11, 1);

    it("reads a first purchase, a paid renewal and a refund from a Creem body, and nothing else", () => {
        const checkout = JSON.stringify({
            created_at: at,
            eventType: "checkout.completed",
            id: "evt_1",
            object: { metadata: { referenceId: "org_1" }, product: { id: "prod_pro" }, subscription: { current_period_start_date: "2026-12-01T00:00:00Z", id: "sub_1" } },
        });
        const renewal = JSON.stringify({ created_at: at, eventType: "subscription.paid", id: "evt_2", object: { current_period_start_date: "2027-01-01T00:00:00Z", id: "sub_1", product: "prod_pro" } });
        const refund = JSON.stringify({ created_at: at, eventType: "refund.created", id: "evt_3", object: { status: "succeeded", subscription: "sub_1" } });

        expect(paymentFact("creem", checkout, 1)).toMatchObject({ eventId: "evt_1", kind: "paid", priceId: "prod_pro", subscriptionId: "sub_1" });
        expect(paymentFact("creem", renewal, 1)).toMatchObject({ eventId: "evt_2", kind: "paid", periodStart: Date.UTC(2027, 0, 1), subscriptionId: "sub_1" });
        expect(paymentFact("creem", refund, 1)).toMatchObject({ eventId: "evt_3", kind: "refund", subscriptionId: "sub_1" });
        expect(paymentFact("creem", JSON.stringify({ eventType: "subscription.active", id: "evt_4", object: {} }), 1)).toBeUndefined();
        expect(paymentFact("creem", JSON.stringify({ eventType: "refund.created", id: "evt_5", object: { status: "pending" } }), 1)).toBeUndefined();
        expect(paymentFact("creem", "not json", 1)).toBeUndefined();
    });

    it("reads the transaction and order a payment, a refund and a dispute name, in either spelling", () => {
        const checkout = JSON.stringify({
            created_at: at,
            eventType: "checkout.completed",
            id: "evt_1",
            object: { metadata: { referenceId: "org_1" }, order: { id: "ord_1", transaction: "tx_1" }, product: { id: "prod_pro" }, subscription: { id: "sub_1" } },
        });
        const renewal = JSON.stringify({ created_at: at, eventType: "subscription.paid", id: "evt_2", object: { id: "sub_1", last_transaction: { id: "tx_2", order: "ord_2" }, product: "prod_pro" } });
        const renewalByKey = JSON.stringify({ created_at: at, eventType: "subscription.paid", id: "evt_2b", object: { id: "sub_1", last_transaction_id: "tx_3", product: "prod_pro" } });
        const refund = JSON.stringify({ created_at: at, eventType: "refund.created", id: "evt_3", object: { order: "ord_1", status: "succeeded", subscription: "sub_1", transaction: { id: "tx_1", order: "ord_1" } } });
        const dispute = JSON.stringify({ created_at: at, eventType: "dispute.created", id: "evt_4", object: { amount: 2900, subscription: "sub_1", transaction: { id: "tx_2", order: "ord_2" } } });

        expect(paymentFact("creem", checkout, 1)).toMatchObject({ kind: "paid", orderId: "ord_1", transactionId: "tx_1" });
        expect(paymentFact("creem", renewal, 1)).toMatchObject({ kind: "paid", orderId: "ord_2", transactionId: "tx_2" });
        expect(paymentFact("creem", renewalByKey, 1)).toMatchObject({ kind: "paid", transactionId: "tx_3" });
        expect(paymentFact("creem", refund, 1)).toMatchObject({ kind: "refund", orderId: "ord_1", subscriptionId: "sub_1", transactionId: "tx_1" });
        expect(paymentFact("creem", checkout, 1)?.customerEmail).toBeUndefined();
        expect(paymentFact("creem", JSON.stringify({ created_at: at, eventType: "subscription.paid", id: "evt_9", object: { customer: { email: "a@b.example", id: "cus_1" }, id: "sub_1", product: "prod_pro" } }), 1)?.customerEmail).toBe(
            "a@b.example",
        );
        expect(paymentFact("creem", dispute, 1)).toMatchObject({ eventId: "evt_4", kind: "chargeback", orderId: "ord_2", subscriptionId: "sub_1", transactionId: "tx_2" });
    });

    it("reads the dev provider's paid and refund markers, and ignores a state change", () => {
        const subscription = { currentPeriodStart: at, id: "sub_1", priceId: "prod_pro", referenceId: "org_1" };

        expect(paymentFact("dev", JSON.stringify({ id: "d1", occurredAt: at, paid: true, subscription, type: "subscription.active" }), 1)).toMatchObject({ kind: "paid", periodStart: at, priceId: "prod_pro" });
        expect(paymentFact("dev", JSON.stringify({ id: "d2", occurredAt: at, refund: { amountMinor: 0 }, subscription, type: "subscription.updated" }), 1)).toMatchObject({ kind: "refund" });
        expect(paymentFact("dev", JSON.stringify({ id: "d3", occurredAt: at, subscription, type: "subscription.updated" }), 1)).toBeUndefined();
    });
});

describe("the link and the attribution", () => {
    it("an organisation with no verified host gets no code, and one with a host gets one that stays the same", async () => {
        const t = root();

        expect(await register(t, REFERRER, [])).toEqual({});

        const first = await register(t);

        expect(first.code).toMatch(/^[A-Za-z0-9_-]{10}$/);
        expect((await register(t)).code).toBe(first.code);
    });

    it("records the referral once and never changes it; an own, unknown or blocked code records nothing", async () => {
        const t = root();
        const { code } = await register(t);
        const other = await register(t, "org_other", ["other.example.de"]);

        expect(await attribute(t, code!)).toEqual({ attributed: true });
        expect(await attribute(t, other.code!)).toEqual({ attributed: false });
        expect(await t.run((ctx) => ctx.db.query("referrals").collect())).toMatchObject([{ code, organizationId: REFERRED, referrerId: REFERRER }]);
        expect(await attribute(t, code!, REFERRER)).toEqual({ attributed: false });
        expect(await attribute(t, "AAAAAAAAAA", "org_x")).toEqual({ attributed: false });
        expect(await attribute(t, "nope", "org_y")).toEqual({ attributed: false });

        await t.withIdentity(platform).mutation(referrals.adminBlock, { blocked: true, organizationId: REFERRER });

        expect(await attribute(t, code!, "org_z")).toEqual({ attributed: false });
        expect(await t.run((ctx) => ctx.runQuery(referrals.referrerOf, { code: code! }))).toBeNull();
    });

    it("the referrer's page shows the link's counts and money, to owners and admins, never to a member", async () => {
        const t = root();
        const { code } = await register(t);

        await attribute(t, code!);
        await paid(t);

        expect(await t.withIdentity(owner).query(referrals.mine, {})).toMatchObject({ canStoreDetails: true, code, earnedMinor: 480, hasDetails: false, openMinor: 480, paying: 1, signedUp: 1 });
        expect(await t.withIdentity(admin).query(referrals.mine, {})).toMatchObject({ code });
        await expect(t.withIdentity({ ...owner, orgRole: "member" }).query(referrals.mine, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(lunoraTest(schema, { shardKey: REFERRER }).withIdentity(owner).query(referrals.mine, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
});

describe("the ledger", () => {
    it("books 20 % of the plan's net catalog price for a paid period, with the price on the row", async () => {
        const t = root();

        await referred(t);

        expect(await paid(t)).toEqual({ outcome: "booked" });
        expect(await ledger(t)).toMatchObject([{ amountMinor: 480, kind: "paid", month: "2026-12", planId: "pro", priceMinor: 2400, referredId: REFERRED, referrerId: REFERRER }]);
        expect((await codeOf(t)).earnedMinor).toBe(480);
    });

    it("a duplicate delivery of one event writes one row", async () => {
        const t = root();

        await referred(t);
        await paid(t, { eventId: "evt_same" });

        expect(await paid(t, { eventId: "evt_same" })).toEqual({ outcome: "duplicate" });
        expect(await ledger(t)).toHaveLength(1);
        expect((await codeOf(t)).earnedMinor).toBe(480);
    });

    it("the same period named by two events (a first purchase can send both) is booked once, a later period again", async () => {
        const t = root();

        await referred(t);
        await paid(t, { eventId: "checkout", periodStart: START });

        expect(await paid(t, { eventId: "renewal-same-start", periodStart: START })).toEqual({ outcome: "same-period" });
        // two events that name different period starts are two periods, however close they arrive
        expect(await paid(t, { at: START + 5000, eventId: "other-start", periodStart: START + 30 * DAY })).toEqual({ outcome: "booked" });
        expect(await paid(t, { at: START + 1000, eventId: "renewal-no-start" })).toEqual({ outcome: "same-period" });

        vi.setSystemTime(START + 61 * DAY);

        expect(await paid(t, { eventId: "next", periodStart: START + 61 * DAY })).toEqual({ outcome: "booked" });
        expect(await ledger(t)).toHaveLength(3);
    });

    it("earns for 12 months from the first paid period, by the time of the event, and not after", async () => {
        const t = root();

        await referred(t);
        await paid(t, { eventId: "first" });

        const months = Array.from({ length: 12 }, (_, index) => Date.UTC(2026, 12 + index, 1, 12) + 0);
        const outcomes: string[] = [];

        for (const [index, at] of months.entries()) {
            // eslint-disable-next-line no-await-in-loop -- in order
            outcomes.push((await paid(t, { at, eventId: `m${index}`, periodStart: at })).outcome);
        }

        // 12 later months starting 1 January 2027 to 1 December 2027 are inside; 1 December 2027 12:00 is the first moment of the 13th.
        expect(outcomes.filter((outcome) => outcome === "booked")).toHaveLength(11);
        expect(outcomes.at(-1)).toBe("outside-window");
        expect((await t.run((ctx) => ctx.db.query("referrals").first()))?.firstPaidAt).toBe(START);
    });

    it("books nothing for an organisation that was not referred, a plan it does not know, or a referral set aside", async () => {
        const t = root();

        await register(t);

        expect(await paid(t)).toEqual({ outcome: "not-referred" });
        expect(await paid(t, { referenceId: undefined, subscriptionId: "sub_unknown" })).toEqual({ outcome: "no-organization" });

        const { code } = await register(t);

        await attribute(t, code!);

        expect(await paid(t, { priceId: "prod_unknown" })).toEqual({ outcome: "no-plan" });

        // both verified the same host: the referral does not count
        await t.run((ctx) => ctx.runMutation(referrals.noteHost, { host: "same.example.de", organizationId: REFERRER }));
        await t.run((ctx) => ctx.runMutation(referrals.noteHost, { host: "same.example.de", organizationId: REFERRED }));

        expect(await paid(t)).toEqual({ outcome: "set-aside" });
        // what earned nothing is written as rows of 0, never as commission
        expect((await ledger(t)).every((row) => row.amountMinor === 0)).toBe(true);
        expect((await codeOf(t)).earnedMinor).toBe(0);
        expect((await t.withIdentity(owner).query(referrals.mine, {})).signedUp).toBe(0);
    });

    it("finds the organisation from the stored subscription when the event names none", async () => {
        const t = root();

        await referred(t);
        await t.run((ctx) =>
            ctx.db.insert("payment_subscriptions", {
                cancelAtPeriodEnd: false,
                createdAt: START,
                priceId: PRO.priceId,
                provider: "creem",
                providerSubscriptionId: "sub_stored",
                quantity: 1,
                referenceId: REFERRED,
                state: "active",
                updatedAt: START,
            } as never),
        );

        expect(await paid(t, { priceId: undefined, referenceId: undefined, subscriptionId: "sub_stored" })).toEqual({ outcome: "booked" });
    });

    it("a refund that names no period takes back the newest one only; a second one is left for the admin and touches nothing else", async () => {
        const t = root();

        await referred(t);
        await paid(t, { eventId: "p1" });
        vi.setSystemTime(START + 31 * DAY);
        await paid(t, { eventId: "p2", periodStart: START + 31 * DAY });

        expect(await paid(t, { eventId: "r1", kind: "refund", priceId: undefined })).toMatchObject({ outcome: "booked" });
        expect((await ledger(t)).filter((row) => row.kind === "refund")).toMatchObject([{ amountMinor: -480 }]);
        // two partial refunds of the same period must not reach back into the one before it
        expect(await paid(t, { eventId: "r2", kind: "refund", priceId: undefined })).toMatchObject({ outcome: "unmatched" });
        expect(await paid(t, { eventId: "r3", kind: "refund", priceId: undefined })).toMatchObject({ outcome: "unmatched" });
        expect(await paid(t, { eventId: "r1", kind: "refund", priceId: undefined })).toMatchObject({ outcome: "duplicate" });
        expect((await codeOf(t)).earnedMinor).toBe(480);
        expect((await ledger(t)).filter((row) => row.cause === "unmatched")).toMatchObject([{ amountMinor: 0 }, { amountMinor: 0 }]);
    });

    it("a refund names its period by the provider's transaction or order id, whatever its age", async () => {
        const t = root();

        await referred(t);
        await paid(t, { eventId: "p1", orderId: "ord_1", transactionId: "tx_1" });
        vi.setSystemTime(START + 31 * DAY);
        await paid(t, { eventId: "p2", orderId: "ord_2", periodStart: START + 31 * DAY, transactionId: "tx_2" });

        expect(await paid(t, { eventId: "r1", kind: "refund", priceId: undefined, transactionId: "tx_1" })).toMatchObject({ outcome: "booked" });
        expect((await codeOf(t)).earnedMinor).toBe(480);
        expect(await paid(t, { eventId: "r2", kind: "refund", orderId: "ord_1", priceId: undefined })).toMatchObject({ outcome: "already-reversed" });
        expect(await paid(t, { eventId: "r3", kind: "refund", orderId: "ord_2", priceId: undefined })).toMatchObject({ outcome: "booked" });
        expect((await codeOf(t)).earnedMinor).toBe(0);
        expect((await ledger(t)).filter((row) => row.kind === "refund")).toHaveLength(2);
    });

    it("an order id several renewals share does not make them one period, and does not name a period for a refund", async () => {
        const t = root();

        await referred(t);
        await paid(t, { eventId: "p1", orderId: "ord_shared", periodStart: START, transactionId: "tx_1" });
        vi.setSystemTime(START + 31 * DAY);

        expect(await paid(t, { eventId: "p2", orderId: "ord_shared", periodStart: START + 31 * DAY, transactionId: "tx_2" })).toEqual({ outcome: "booked" });
        expect((await codeOf(t)).earnedMinor).toBe(960);
        // the shared order names no period: the newest one goes back, and only that one
        expect(await paid(t, { eventId: "r1", kind: "refund", orderId: "ord_shared", priceId: undefined })).toMatchObject({ outcome: "booked" });
        expect((await codeOf(t)).earnedMinor).toBe(480);
        expect(await paid(t, { eventId: "r2", kind: "refund", orderId: "ord_shared", priceId: undefined })).toMatchObject({ outcome: "unmatched" });
        expect((await codeOf(t)).earnedMinor).toBe(480);
    });

    it("a refund naming an id the ledger never saw falls back to the newest period, once", async () => {
        const t = root();

        await referred(t);
        await paid(t, { eventId: "p1", transactionId: "tx_1" });

        expect(await paid(t, { eventId: "r1", kind: "refund", priceId: undefined, transactionId: "tx_other" })).toMatchObject({ outcome: "booked" });
        expect(await paid(t, { eventId: "r2", kind: "refund", priceId: undefined, transactionId: "tx_other" })).toMatchObject({ outcome: "unmatched" });
        expect((await codeOf(t)).earnedMinor).toBe(0);
    });

    it("a chargeback takes the period back like a refund, and is marked as one", async () => {
        const t = root();

        await referred(t);
        await paid(t, { eventId: "p1", transactionId: "tx_1" });

        expect(await paid(t, { eventId: "cb1", kind: "chargeback", priceId: undefined, transactionId: "tx_1" })).toMatchObject({ outcome: "booked" });
        expect((await ledger(t)).filter((row) => row.kind === "refund")).toMatchObject([{ amountMinor: -480, cause: "chargeback" }]);
        expect((await codeOf(t)).earnedMinor).toBe(0);
    });

    it("a refund reverses for a blocked referrer and for a referral set aside, and the ledger tells which event it was", async () => {
        const t = root().withIdentity(platform);

        await referred(t);
        await paid(t, { eventId: "p1", transactionId: "tx_1" });
        await t.mutation(referrals.adminBlock, { blocked: true, organizationId: REFERRER });

        expect(await paid(t, { eventId: "late", kind: "paid", periodStart: START + 40 * DAY, at: START + 40 * DAY })).toEqual({ outcome: "set-aside" });
        expect(await paid(t, { eventId: "r1", kind: "refund", priceId: undefined, transactionId: "tx_1" })).toMatchObject({ outcome: "booked" });
        expect((await codeOf(t)).earnedMinor).toBe(0);
    });

    it("a host exclusion after commission was booked reverses it, and what was already paid out carries over as a negative amount", async () => {
        const t = root().withIdentity(platform);

        await referred(t);

        for (let index = 0; index < 6; index += 1) {
            vi.setSystemTime(START + index * 31 * DAY);
            // eslint-disable-next-line no-await-in-loop -- in order
            await paid(t, { eventId: `e${index}`, periodStart: START + index * 31 * DAY });
        }

        await t.mutation(referrals.adminMarkPaid, { amountMinor: 2880, organizationId: REFERRER, paidAt: Date.now(), reference: "SEPA 1" });
        // one more period earned after the payout, then both sides verify the same host
        vi.setSystemTime(START + 6 * 31 * DAY);
        await paid(t, { eventId: "e6", periodStart: START + 6 * 31 * DAY });
        await t.run((ctx) => ctx.runMutation(referrals.noteHost, { host: "shared.example.de", organizationId: REFERRER }));
        await t.run((ctx) => ctx.runMutation(referrals.noteHost, { host: "shared.example.de", organizationId: REFERRED }));

        const code = await codeOf(t);

        expect(code.earnedMinor).toBe(0);
        expect(code.paidMinor).toBe(2880);
        expect((await t.query(referrals.adminPartners, { month: "2027-06" })).rows[0]).toMatchObject({ openMinor: -2880, payable: false });
        // a refund that arrives afterwards finds nothing left to reverse
        expect(await paid(t, { eventId: "late-refund", kind: "refund", priceId: undefined })).toMatchObject({ outcome: "unmatched" });
        expect((await codeOf(t)).earnedMinor).toBe(0);
    });
});

describe("payments that earned nothing", () => {
    it("a refund of a payment outside the 12 months leaves the commission of month 12 alone", async () => {
        const t = root();

        await referred(t);
        await paid(t, { eventId: "first", transactionId: "tx_1" });

        const month12 = Date.UTC(2027, 10, 1, 12);
        const month13 = Date.UTC(2027, 11, 1, 12);

        vi.setSystemTime(month12);
        expect(await paid(t, { at: month12, eventId: "m12", periodStart: month12, transactionId: "tx_12" })).toEqual({ outcome: "booked" });
        vi.setSystemTime(month13);
        expect(await paid(t, { at: month13, eventId: "m13", periodStart: month13, transactionId: "tx_13" })).toEqual({ outcome: "outside-window" });
        expect(await paid(t, { at: month13, eventId: "m13-replay", periodStart: month13, transactionId: "tx_13" })).toEqual({ outcome: "outside-window" });

        // refunded by its own id: recognised, nothing taken back
        expect(await paid(t, { eventId: "r13", kind: "refund", priceId: undefined, transactionId: "tx_13" })).toMatchObject({ outcome: "not-earned" });
        expect((await codeOf(t)).earnedMinor).toBe(960);
        // refunded without an id: the newest payment earned nothing, so nothing goes back either
        expect(await paid(t, { eventId: "r13b", kind: "refund", priceId: undefined })).toMatchObject({ outcome: "unmatched" });
        expect((await codeOf(t)).earnedMinor).toBe(960);
    });

    it("the same holds for a payment with no plan and for one of a referral set aside", async () => {
        const t = root().withIdentity(platform);

        await referred(t);
        await paid(t, { eventId: "p1", transactionId: "tx_1" });
        expect(await paid(t, { at: START + 5 * DAY, eventId: "noplan", priceId: "prod_unknown", transactionId: "tx_np" })).toEqual({ outcome: "no-plan" });
        await t.mutation(referrals.adminBlock, { blocked: true, organizationId: REFERRER });
        expect(await paid(t, { at: START + 40 * DAY, eventId: "blocked", periodStart: START + 40 * DAY, transactionId: "tx_b" })).toEqual({ outcome: "set-aside" });

        expect(await paid(t, { eventId: "r1", kind: "refund", priceId: undefined, transactionId: "tx_np" })).toMatchObject({ outcome: "not-earned" });
        expect(await paid(t, { eventId: "r2", kind: "refund", priceId: undefined, transactionId: "tx_b" })).toMatchObject({ outcome: "not-earned" });
        expect((await codeOf(t)).earnedMinor).toBe(480);
    });
});

describe("a referrer organisation that was deleted", () => {
    const erase = (t: Root) => t.run((ctx) => referrals.eraseOrganizationReferral(ctx as never, REFERRER));
    const feedJobs = (t: Root) => t.scheduler.list().filter((job) => job.functionPath === "activity:recordSystem");

    it("takes no new sign-ups, books no commission, writes nothing to its erased feed, and keeps its ledger off the payable list", async () => {
        const t = root().withIdentity(platform);
        const { code } = await register(t);

        await attribute(t, code!);
        for (let index = 0; index < 6; index += 1) {
            vi.setSystemTime(START + index * 31 * DAY);
            // eslint-disable-next-line no-await-in-loop -- in order
            await paid(t, { eventId: `e${index}`, periodStart: START + index * 31 * DAY, transactionId: `tx_${index}` });
        }

        const before = feedJobs(t).length;

        await erase(t);

        // no new sign-up reaches it
        expect(await t.run((ctx) => ctx.runQuery(referrals.referrerOf, { code: code! }))).toBeNull();
        expect(await attribute(t, code!, "org_new")).toEqual({ attributed: false });
        expect(await register(t)).toEqual({});
        // no new commission, and an event for the referral already made is set aside
        expect(await paid(t, { at: START + 400 * DAY, eventId: "late", periodStart: START + 400 * DAY })).toEqual({ outcome: "set-aside" });
        // a refund still reverses, and writes to no feed
        expect(await paid(t, { eventId: "r1", kind: "refund", priceId: undefined, transactionId: "tx_5" })).toMatchObject({ outcome: "booked" });
        expect(feedJobs(t)).toHaveLength(before);
        // the ledger stays, and is not payable
        expect((await codeOf(t)).deletedAt).toBeDefined();
        expect((await ledger(t)).length).toBeGreaterThan(6);
        expect((await t.query(referrals.adminPartners, { month: "2026-12" })).rows[0]).toMatchObject({ deleted: true, openMinor: 2400, payable: false });
        await expect(t.mutation(referrals.adminMarkPaid, { amountMinor: 2400, organizationId: REFERRER, paidAt: Date.now(), reference: "ref" })).rejects.toMatchObject({ code: "UNPROCESSABLE" });
    });

    it("a live referrer still writes its feed", async () => {
        const t = root();

        await referred(t);
        await paid(t, { eventId: "p1" });

        expect(feedJobs(t).length).toBeGreaterThan(0);
    });
});

describe("the same-period guard", () => {
    it("a checkout without a subscription id and the renewal that follows are one period", async () => {
        const t = root();

        await referred(t);

        expect(await paid(t, { eventId: "checkout", periodStart: undefined, subscriptionId: undefined })).toEqual({ outcome: "booked" });
        expect(await paid(t, { at: START + 4000, eventId: "renewal", periodStart: START, subscriptionId: "sub_1" })).toEqual({ outcome: "same-period" });
        expect(await ledger(t)).toHaveLength(1);
        expect((await codeOf(t)).earnedMinor).toBe(480);
    });

    it("period starts less than a day apart are one period, a month apart are two", async () => {
        const t = root();

        await referred(t);
        await paid(t, { eventId: "a", periodStart: START });

        expect(await paid(t, { at: START + 2000, eventId: "b", periodStart: START + 1000 })).toEqual({ outcome: "same-period" });
        expect(await paid(t, { at: START + 3000, eventId: "c", periodStart: START + 23 * 60 * 60 * 1000 })).toEqual({ outcome: "same-period" });

        vi.setSystemTime(START + 31 * DAY);

        expect(await paid(t, { eventId: "d", periodStart: START + 31 * DAY })).toEqual({ outcome: "booked" });
    });

    it("replayed and reordered events book the period once", async () => {
        const t = root();

        await referred(t);

        // the renewal event is delivered before the checkout it belongs to, then both again
        expect(await paid(t, { at: START + 5000, eventId: "renewal", periodStart: START })).toEqual({ outcome: "booked" });
        expect(await paid(t, { at: START, eventId: "checkout", periodStart: undefined, subscriptionId: undefined })).toEqual({ outcome: "same-period" });
        expect(await paid(t, { at: START + 5000, eventId: "renewal", periodStart: START })).toEqual({ outcome: "duplicate" });
        // the dropped event writes no row of its own, so its redelivery is dropped the same way
        expect(await paid(t, { at: START, eventId: "checkout", periodStart: undefined, subscriptionId: undefined })).toEqual({ outcome: "same-period" });
        expect(await ledger(t)).toHaveLength(1);
        expect((await codeOf(t)).earnedMinor).toBe(480);
    });

    it("the same transaction named by both events is one period, and a refund can then name either id", async () => {
        const t = root();

        await referred(t);
        await paid(t, { eventId: "checkout", orderId: "ord_1", periodStart: undefined, subscriptionId: undefined });

        expect(await paid(t, { eventId: "renewal", periodStart: START, transactionId: "tx_1" })).toEqual({ outcome: "same-period" });
        // the ids of the dropped event are kept on the booked row
        expect(await paid(t, { eventId: "r1", kind: "refund", priceId: undefined, transactionId: "tx_1" })).toMatchObject({ outcome: "booked" });
        expect((await codeOf(t)).earnedMinor).toBe(0);
    });
});

describe("a www. prefix does not make a host another host", () => {
    it("www.example.de and example.de are one host for the referral rule, on either side and on either order", async () => {
        const t = root();

        await referred(t);
        await paid(t, { eventId: "p1" });
        await t.run((ctx) => ctx.runMutation(referrals.noteHost, { host: "www.kunde.example.de", organizationId: REFERRER }));
        await t.run((ctx) => ctx.runMutation(referrals.noteHost, { host: "kunde.example.de", organizationId: REFERRED }));

        expect((await t.run((ctx) => ctx.db.query("referrals").first()))?.excludedReason).toBe("host");
        expect(await paid(t, { at: START + 40 * DAY, eventId: "p2", periodStart: START + 40 * DAY })).toEqual({ outcome: "set-aside" });
    });

    it("a host that only shares a registrable domain is another host", async () => {
        const t = root();

        await referred(t);
        await t.run((ctx) => ctx.runMutation(referrals.noteHost, { host: "kunde.example.de", organizationId: REFERRER }));
        await t.run((ctx) => ctx.runMutation(referrals.noteHost, { host: "www.other.example.de", organizationId: REFERRED }));
        await t.run((ctx) => ctx.runMutation(referrals.noteHost, { host: "shop.kunde.example.de", organizationId: REFERRED }));

        expect((await t.run((ctx) => ctx.db.query("referrals").first()))?.excludedReason).toBeUndefined();
    });
});

describe("the payout list", () => {
    const earn = async (t: Root, periods: number) => {
        await referred(t);

        for (let index = 0; index < periods; index += 1) {
            vi.setSystemTime(START + index * 31 * DAY);
            // eslint-disable-next-line no-await-in-loop -- in order
            await paid(t, { eventId: `e${index}`, periodStart: START + index * 31 * DAY });
        }
    };

    it("lists a referrer with its month and open amount; under 25 EUR it carries over and cannot be paid", async () => {
        const t = root().withIdentity(platform);

        await earn(t, 4);

        const december = await t.query(referrals.adminPartners, { month: "2026-12" });

        expect(december.minMinor).toBe(MIN_PAYOUT_MINOR);
        expect(december.rows).toEqual([
            {
                blocked: false,
                deleted: false,
                detailsUnreadable: false,
                hasDetails: false,
                heldMinor: 0,
                monthMinor: 480,
                openMinor: 1920,
                organizationId: REFERRER,
                paidMinor: 0,
                payable: false,
                payableMinor: 1920,
                suspects: [],
                unmatched: 0,
            },
        ]);
        await expect(t.mutation(referrals.adminMarkPaid, { amountMinor: 1920, organizationId: REFERRER, paidAt: START, reference: "ref" })).rejects.toMatchObject({ code: "UNPROCESSABLE" });

        // a month with nothing new still shows what carried over
        expect((await t.query(referrals.adminPartners, { month: "2027-06" })).rows).toMatchObject([{ monthMinor: 0, openMinor: 1920 }]);
    });

    it("pays what is open once it reaches 25 EUR, only for the amount the admin saw, and the open amount is zero after", async () => {
        const t = root().withIdentity(platform);

        await earn(t, 6);

        expect((await t.query(referrals.adminPartners, { month: "2026-12" })).rows[0]).toMatchObject({ openMinor: 2880, payable: true });
        await expect(t.mutation(referrals.adminMarkPaid, { amountMinor: 2400, organizationId: REFERRER, paidAt: Date.now(), reference: "ref" })).rejects.toMatchObject({ code: "CONFLICT" });
        await expect(t.mutation(referrals.adminMarkPaid, { amountMinor: 2880, organizationId: REFERRER, paidAt: Date.now(), reference: "  " })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
        await t.mutation(referrals.adminMarkPaid, { amountMinor: 2880, organizationId: REFERRER, paidAt: Date.now(), reference: "SEPA 2026-12" });

        expect((await t.query(referrals.adminPartners, { month: "2026-12" })).rows[0]).toMatchObject({ openMinor: 0, paidMinor: 2880, payable: false });
        expect(await t.run((ctx) => ctx.db.query("referral_payouts").collect())).toMatchObject([{ amountMinor: 2880, reference: "SEPA 2026-12", referrerId: REFERRER }]);
        await expect(t.mutation(referrals.adminMarkPaid, { amountMinor: 2880, organizationId: REFERRER, paidAt: Date.now(), reference: "again" })).rejects.toMatchObject({ code: "UNPROCESSABLE" });
    });

    it("a refund after the list was read changes the open amount, so paying the old amount is refused", async () => {
        const t = root().withIdentity(platform);

        await earn(t, 7);
        await paid(t, { eventId: "late-refund", kind: "refund", priceId: undefined });

        await expect(t.mutation(referrals.adminMarkPaid, { amountMinor: 3360, organizationId: REFERRER, paidAt: Date.now(), reference: "ref" })).rejects.toMatchObject({ code: "CONFLICT" });
    });

    it("a blocked referrer earns nothing new and is not payable", async () => {
        const t = root().withIdentity(platform);

        await earn(t, 6);
        await t.mutation(referrals.adminBlock, { blocked: true, organizationId: REFERRER });

        expect(await paid(t, { at: START + 400 * DAY, eventId: "after-block" })).toEqual({ outcome: "set-aside" });
        expect((await t.query(referrals.adminPartners, { month: "2026-12" })).rows[0]).toMatchObject({ blocked: true, payable: false });
        await expect(t.mutation(referrals.adminMarkPaid, { amountMinor: 2880, organizationId: REFERRER, paidAt: Date.now(), reference: "ref" })).rejects.toMatchObject({ code: "UNPROCESSABLE" });
    });

    it("only the platform admin reads or changes it", async () => {
        const t = root();

        await earn(t, 1);

        await expect(t.withIdentity(owner).query(referrals.adminPartners, { month: "2026-12" })).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(t.withIdentity(owner).mutation(referrals.adminBlock, { blocked: true, organizationId: REFERRER })).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(t.withIdentity(platform).query(referrals.adminPartners, { month: "bad" })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    });
});

describe("the payout details", () => {
    const details = { holder: "Kunde GmbH", iban: "DE89 3704 0044 0532 0130 00", vatId: "de123456789" };

    it("are sealed: the stored text holds no IBAN, an owner reads them back, an admin and a member do not", async () => {
        const t = root();

        await register(t);
        await t.withIdentity(owner).action(referrals.savePayoutDetails, details);

        const row = await t.run((ctx) => ctx.db.query("payout_details").first());

        expect(row?.sealed).not.toContain("DE89");
        expect(row?.sealed).not.toContain("Kunde");
        expect(await t.withIdentity(owner).action(referrals.payoutDetails, {})).toEqual({ holder: "Kunde GmbH", iban: "DE89370400440532013000", vatId: "DE123456789" });
        await expect(t.withIdentity(admin).action(referrals.payoutDetails, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(t.withIdentity(admin).action(referrals.savePayoutDetails, details)).rejects.toMatchObject({ code: "FORBIDDEN" });
        expect((await t.withIdentity(owner).query(referrals.mine, {})).hasDetails).toBe(true);
        // the page's data carries no part of them
        expect(JSON.stringify(await t.withIdentity(admin).query(referrals.mine, {}))).not.toContain("DE89");
    });

    it("another organisation's blob does not open, and the admin reads the details through a logged call", async () => {
        const t = root();

        await register(t);
        await t.withIdentity(owner).action(referrals.savePayoutDetails, details);

        const sealed = (await t.run((ctx) => ctx.db.query("payout_details").first()))!.sealed;

        await t.run((ctx) => ctx.runMutation(referrals.storeDetails, { organizationId: "org_other", sealed }));

        expect(await t.withIdentity(platform).action(referrals.adminPayoutDetails, { organizationId: "org_other" })).toEqual({ unreadable: true });
        expect(await t.withIdentity(platform).action(referrals.adminPayoutDetails, { organizationId: "org_none" })).toBeNull();
        expect(await t.withIdentity(platform).action(referrals.adminPayoutDetails, { organizationId: REFERRER })).toMatchObject({ iban: "DE89370400440532013000" });
    });

    it("refuses an invalid IBAN, and without the key nothing is stored", async () => {
        const t = root();
        const bare = root({ REFERRALS_ENABLED: "1" });

        await expect(t.withIdentity(owner).action(referrals.savePayoutDetails, { ...details, iban: "DE00 0000 0000 0000 0000 00" })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
        await expect(bare.withIdentity(owner).action(referrals.savePayoutDetails, details)).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
        expect(await bare.run((ctx) => ctx.db.query("payout_details").collect())).toHaveLength(0);
        expect((await bare.withIdentity(owner).query(referrals.mine, {})).canStoreDetails).toBe(false);
    });

    it("the export is CSV with the payable referrers' details, quoted, and for the platform admin only", async () => {
        const t = root();

        await referred(t);

        for (let index = 0; index < 6; index += 1) {
            vi.setSystemTime(START + index * 31 * DAY);
            // eslint-disable-next-line no-await-in-loop -- in order
            await paid(t, { eventId: `x${index}`, periodStart: START + index * 31 * DAY });
        }

        await t.withIdentity(owner).action(referrals.savePayoutDetails, { ...details, holder: "=SUM(1)" });

        const { csv, filename } = await t.withIdentity(platform).action(referrals.adminExport, { month: "2026-12" });

        expect(filename).toBe("partner-2026-12.csv");
        expect(csv.split("\r\n")[1]).toBe(`${REFERRER},480,2880,yes,'=SUM(1),DE89370400440532013000,DE123456789,0`);
        await expect(t.withIdentity(owner).action(referrals.adminExport, { month: "2026-12" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("deleting the organisation deletes the details and the hosts, and keeps the ledger", async () => {
        const t = root();

        await referred(t);
        await paid(t);
        await t.withIdentity(owner).action(referrals.savePayoutDetails, details);
        await t.run((ctx) => referrals.eraseOrganizationReferral(ctx as never, REFERRER));

        expect(await t.run((ctx) => ctx.db.query("payout_details").collect())).toHaveLength(0);
        expect(await t.run((ctx) => ctx.db.query("org_hosts").collect())).toHaveLength(0);
        expect(await ledger(t)).toHaveLength(1);
    });
});

describe("a referral made by the referrer's own people", () => {
    const members = ["owner@referrer.example", "team@referrer.example"];
    const screenWith = (t: Root, emails: string[]) => t.run((ctx) => ctx.runMutation(referrals.screen, { referredId: REFERRED, referrerEmails: emails }));
    const partner = async (t: Root) => (await t.query(referrals.adminPartners, { month: "2026-12" })).rows[0];

    /** Six paid periods of a referral created by `creatorEmail`: 28.80 EUR, over the payout minimum. */
    const earnedFrom = async (t: Root, creatorEmail?: string) => {
        const { code } = await register(t);

        await t.run((ctx) => ctx.runMutation(referrals.attribute, { code: code!, creatorEmail, organizationId: REFERRED }));

        for (let index = 0; index < 6; index += 1) {
            vi.setSystemTime(START + index * 31 * DAY);
            // eslint-disable-next-line no-await-in-loop -- in order
            await paid(t, { eventId: `e${index}`, periodStart: START + index * 31 * DAY });
        }
    };

    it("the creator's address, however it is written, flags the referral and holds its commission off the payable list", async () => {
        const t = root().withIdentity(platform);

        await earnedFrom(t, "  Team@Referrer.EXAMPLE ");

        expect((await t.run((ctx) => ctx.db.query("referrals").first()))?.creatorEmail).toBe("team@referrer.example");
        expect(await book(t, { at: START + 7 * 31 * DAY, eventId: "e7", periodStart: START + 7 * 31 * DAY })).toMatchObject({ referredId: REFERRED, referrerId: REFERRER, screen: true });
        expect(await screenWith(t, members)).toEqual({ suspect: true });
        expect(await partner(t)).toMatchObject({ heldMinor: 3360, openMinor: 3360, payable: false, payableMinor: 0, suspects: [REFERRED] });
        await expect(t.mutation(referrals.adminMarkPaid, { amountMinor: 3360, organizationId: REFERRER, paidAt: Date.now(), reference: "ref" })).rejects.toMatchObject({ code: "UNPROCESSABLE" });
        // a later event no longer asks for the comparison
        expect(await book(t, { at: START + 8 * 31 * DAY, eventId: "e8", periodStart: START + 8 * 31 * DAY })).toMatchObject({ screen: false });
    });

    it("the payer's address, as the payment customer holds it, flags the referral too", async () => {
        const t = root().withIdentity(platform);

        await earnedFrom(t, "someone@customer.example");
        await t.run((ctx) => ctx.db.insert("payment_customers", { createdAt: START, email: "Owner@Referrer.example", provider: "creem", providerCustomerId: "cus_1", referenceId: REFERRED } as never));

        expect(await screenWith(t, members)).toEqual({ suspect: true });
        expect((await t.run((ctx) => ctx.db.query("referrals").first()))?.payerEmail).toBe("owner@referrer.example");
        expect(await partner(t)).toMatchObject({ heldMinor: 2880, payable: false });
    });

    it("the address the payer gave the provider's checkout flags the referral, whatever the payment customer holds", async () => {
        const t = root().withIdentity(platform);

        await earnedFrom(t, "someone@customer.example");

        expect(await t.run((ctx) => ctx.runMutation(referrals.screen, { payerEmail: " Team@Referrer.example", referredId: REFERRED, referrerEmails: members }))).toEqual({ suspect: true });
        expect((await t.run((ctx) => ctx.db.query("referrals").first()))?.payerEmail).toBe("team@referrer.example");
    });

    it("a different address is not flagged, and its commission stays payable", async () => {
        const t = root().withIdentity(platform);

        await earnedFrom(t, "someone@customer.example");
        await t.run((ctx) => ctx.db.insert("payment_customers", { createdAt: START, email: "billing@customer.example", provider: "creem", providerCustomerId: "cus_1", referenceId: REFERRED } as never));

        expect(await screenWith(t, members)).toEqual({ suspect: false });
        expect(await partner(t)).toMatchObject({ heldMinor: 0, payable: true, payableMinor: 2880, suspects: [] });
        await t.mutation(referrals.adminMarkPaid, { amountMinor: 2880, organizationId: REFERRER, paidAt: Date.now(), reference: "SEPA" });
    });

    it("clearing a suspect makes its rows payable, and only for the amount that was held back", async () => {
        const t = root().withIdentity(platform);

        await earnedFrom(t, "owner@referrer.example");
        await screenWith(t, members);

        expect(await partner(t)).toMatchObject({ payable: false });

        await t.mutation(referrals.adminReview, { decision: "clear", referredId: REFERRED });

        expect(await partner(t)).toMatchObject({ heldMinor: 0, payable: true, payableMinor: 2880, suspects: [] });
        // a cleared referral is not compared again, even when the addresses still match
        expect(await screenWith(t, members)).toEqual({ suspect: false });
        await expect(t.mutation(referrals.adminMarkPaid, { amountMinor: 2400, organizationId: REFERRER, paidAt: Date.now(), reference: "ref" })).rejects.toMatchObject({ code: "CONFLICT" });
        await t.mutation(referrals.adminMarkPaid, { amountMinor: 2880, organizationId: REFERRER, paidAt: Date.now(), reference: "SEPA" });
        expect((await codeOf(t)).paidMinor).toBe(2880);
    });

    it("only the held part is withheld: the rest of the referrer's earnings stays payable", async () => {
        const t = root().withIdentity(platform);

        await earnedFrom(t, "owner@referrer.example");

        // a second, honest referral of the same referrer, with 28.80 EUR of its own
        const { code } = await register(t);

        await t.run((ctx) => ctx.runMutation(referrals.attribute, { code: code!, creatorEmail: "other@customer.example", organizationId: "org_honest" }));

        for (let index = 0; index < 6; index += 1) {
            vi.setSystemTime(START + 200 * DAY + index * 31 * DAY);
            // eslint-disable-next-line no-await-in-loop -- in order
            await paid(t, { eventId: `h${index}`, periodStart: START + 200 * DAY + index * 31 * DAY, referenceId: "org_honest", subscriptionId: "sub_honest" });
        }

        await screenWith(t, members);

        expect(await partner(t)).toMatchObject({ heldMinor: 2880, openMinor: 5760, payable: true, payableMinor: 2880 });
        await expect(t.mutation(referrals.adminMarkPaid, { amountMinor: 5760, organizationId: REFERRER, paidAt: Date.now(), reference: "ref" })).rejects.toMatchObject({ code: "CONFLICT" });
        expect(await t.mutation(referrals.adminMarkPaid, { amountMinor: 2880, organizationId: REFERRER, paidAt: Date.now(), reference: "SEPA" })).toEqual({ openMinor: 2880 });
    });

    it("blocking a suspect excludes the referral and takes its commission back", async () => {
        const t = root().withIdentity(platform);

        await earnedFrom(t, "owner@referrer.example");
        await screenWith(t, members);
        await t.mutation(referrals.adminReview, { decision: "block", referredId: REFERRED });

        expect(await t.run((ctx) => ctx.db.query("referrals").first())).toMatchObject({ excludedReason: "suspect" });
        expect((await codeOf(t)).earnedMinor).toBe(0);
        expect(await paid(t, { at: START + 300 * DAY, eventId: "later", periodStart: START + 300 * DAY })).toEqual({ outcome: "set-aside" });
        await expect(t.mutation(referrals.adminReview, { decision: "clear", referredId: REFERRED })).rejects.toMatchObject({ code: "NOT_FOUND" });
    });

    it("a refund of a suspect's period still reverses it, and the held amount follows the ledger", async () => {
        const t = root().withIdentity(platform);

        await earnedFrom(t, "owner@referrer.example");
        await screenWith(t, members);
        await paid(t, { eventId: "refund-1", kind: "refund", priceId: undefined });

        expect(await partner(t)).toMatchObject({ heldMinor: 2400, openMinor: 2400 });
    });

    it("deleting the organisation clears the addresses its referral kept", async () => {
        const t = root();

        await earnedFrom(t, "owner@referrer.example");
        await screenWith(t, members);
        await t.run((ctx) => referrals.eraseOrganizationReferral(ctx as never, REFERRED));

        expect(await t.run((ctx) => ctx.db.query("referrals").first())).toMatchObject({ creatorEmail: null, payerEmail: null, review: "suspect" });
    });
});

describe("payout details of an owner whose account goes", () => {
    it("are deleted for that organisation only", async () => {
        const t = lunoraTest(schema, { shardKey: "__root__" });

        await t.run(async (ctx) => {
            await ctx.db.insert("payout_details", { organizationId: "org_a", sealed: "x", updatedAt: 1 });
            await ctx.db.insert("payout_details", { organizationId: "org_b", sealed: "y", updatedAt: 1 });
            await ctx.runMutation(referrals.dropPayoutDetails, { organizationId: "org_a" });
            // Again, for an organisation without any: nothing to do.
            await ctx.runMutation(referrals.dropPayoutDetails, { organizationId: "org_a" });
        });

        expect((await t.run((ctx) => ctx.db.query("payout_details").collect())).map((row) => row.organizationId)).toEqual(["org_b"]);
        t.close();
    });
});

describe("payout details no key opens", () => {
    const OLD = { DATA_ENCRYPTION_KEY: "o".repeat(40), REFERRALS_ENABLED: "1" };
    const NEW = { DATA_ENCRYPTION_KEY: "n".repeat(40), REFERRALS_ENABLED: "1" };
    const json = JSON.stringify({ holder: "Kunde GmbH", iban: "DE89370400440532013000" });

    /** A payable referrer whose details were sealed under the old key. */
    const sealedUnder = async (env: Record<string, string>, reading: Record<string, string>, format: "v1" | "v2" = "v2") => {
        const t = root(reading);
        const sealed = await seal({ env }, "payout-details", REFERRER, json);

        await referred(t);

        for (let index = 0; index < 6; index += 1) {
            vi.setSystemTime(START + index * 31 * DAY);
            // eslint-disable-next-line no-await-in-loop -- in order
            await paid(t, { eventId: `e${index}`, periodStart: START + index * 31 * DAY });
        }

        await t.run((ctx) => ctx.runMutation(referrals.storeDetails, { organizationId: REFERRER, sealed: format === "v1" ? sealed.replace(/^v2\.[0-9a-f]{8}\./, "v1.") : sealed }));

        return t.withIdentity(platform);
    };

    it("shows 'Angaben nicht lesbar' in the list, the details and the CSV instead of an empty IBAN, and never the value", async () => {
        const t = await sealedUnder(OLD, NEW);

        expect((await t.query(referrals.adminPartners, { month: "2026-12" })).rows[0]).toMatchObject({ detailsUnreadable: true, hasDetails: true });
        expect(await t.action(referrals.adminPayoutDetails, { organizationId: REFERRER })).toEqual({ unreadable: true });

        const { csv } = await t.action(referrals.adminExport, { month: "2026-12" });

        expect(csv.split("\r\n")[1]).toBe(`${REFERRER},480,2880,yes,Angaben nicht lesbar,,,0`);
        expect(csv).not.toContain("DE89");
    });

    it("a text of the first format shows only when it is opened: the list cannot tell, the details and the CSV can", async () => {
        const t = await sealedUnder(OLD, NEW, "v1");

        expect((await t.query(referrals.adminPartners, { month: "2026-12" })).rows[0]).toMatchObject({ detailsUnreadable: false, hasDetails: true });
        expect(await t.action(referrals.adminPayoutDetails, { organizationId: REFERRER })).toEqual({ unreadable: true });
        expect((await t.action(referrals.adminExport, { month: "2026-12" })).csv).toContain("Angaben nicht lesbar");
    });

    it("with the old key as DATA_ENCRYPTION_KEY_PREVIOUS the same details open, in the list, the details and the CSV", async () => {
        for (const format of ["v2", "v1"] as const) {
            // eslint-disable-next-line no-await-in-loop -- one case after the other
            const t = await sealedUnder(OLD, { ...NEW, DATA_ENCRYPTION_KEY_PREVIOUS: OLD.DATA_ENCRYPTION_KEY }, format);

            // eslint-disable-next-line no-await-in-loop -- see above
            expect((await t.query(referrals.adminPartners, { month: "2026-12" })).rows[0]).toMatchObject({ detailsUnreadable: false });
            // eslint-disable-next-line no-await-in-loop -- see above
            expect(await t.action(referrals.adminPayoutDetails, { organizationId: REFERRER })).toMatchObject({ iban: "DE89370400440532013000" });
            // eslint-disable-next-line no-await-in-loop -- see above
            expect((await t.action(referrals.adminExport, { month: "2026-12" })).csv).toContain("DE89370400440532013000");
        }
    });
});

describe("a refund takes back its share of the period's commission", () => {
    /** A payment of 1210 (1000 and 21 % tax, in EUR) that earned 480, named by its transaction, and a refund of `refundMinor` of it. */
    const setUp = async () => {
        const t = root();

        await referred(t);
        await paid(t, { eventId: "p1", orderId: "ord_1", transactionId: "tx_1" });

        return t;
    };
    const refund = (t: Root, eventId: string, refundMinor: number | undefined, extra: Record<string, unknown> = {}) =>
        paid(t, { eventId, kind: "refund", orderId: "ord_1", paidMinor: 1210, priceId: undefined, refundMinor, transactionId: "tx_1", ...extra });
    const reversals = async (t: Root) => (await ledger(t)).filter((row) => row.kind === "refund").map((row) => row.amountMinor).sort((a, b) => a - b);

    it("rounds a share down, and takes the whole commission for a whole refund or more", () => {
        expect(refundShareOf(480, 363, 1210)).toBe(144);
        expect(refundShareOf(481, 1, 2)).toBe(240);
        expect(refundShareOf(100, 1, 3)).toBe(33);
        expect(refundShareOf(100, 2, 3)).toBe(66);
        expect(refundShareOf(480, 1210, 1210)).toBe(480);
        expect(refundShareOf(480, 5000, 1210)).toBe(480);
        expect([refundShareOf(480, undefined, 1210), refundShareOf(480, 363, undefined), refundShareOf(480, 0, 1210), refundShareOf(480, 363, 0), refundShareOf(480, 36.5, 1210)]).toStrictEqual([
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
        ]);
    });

    it("a 30 % partial refund takes back 30 % of the commission, and the rest stays", async () => {
        const t = await setUp();

        expect(await refund(t, "r1", 363)).toEqual({ outcome: "booked" });
        expect(await reversals(t)).toStrictEqual([-144]);
        expect((await codeOf(t)).earnedMinor).toBe(336);
        expect((await ledger(t)).find((row) => row.kind === "paid")).toMatchObject({ amountMinor: 480, reversedMinor: 144 });
    });

    it("two partial refunds that add up past 100 % take back the commission once, not more", async () => {
        const t = await setUp();

        await refund(t, "r1", 726);
        await refund(t, "r2", 726);

        expect(await reversals(t)).toStrictEqual([-288, -192]);
        expect((await codeOf(t)).earnedMinor).toBe(0);
        expect((await ledger(t)).find((row) => row.kind === "paid")).toMatchObject({ reversedMinor: 480 });
        // nothing is left to take back: a third refund of the period is recorded as taken back already
        expect(await refund(t, "r3", 100)).toEqual({ outcome: "already-reversed" });
        expect((await codeOf(t)).earnedMinor).toBe(0);
    });

    it("a refund of the whole payment takes back the whole commission, also what an earlier partial refund left", async () => {
        const t = await setUp();

        await refund(t, "r1", 363);
        await refund(t, "r2", 1210);

        expect(await reversals(t)).toStrictEqual([-336, -144]);
        expect((await codeOf(t)).earnedMinor).toBe(0);
    });

    it("a refund with no usable amounts, or an amount of zero, takes back the whole commission as before", async () => {
        const none = await setUp();

        await refund(none, "r1", undefined, { paidMinor: undefined });

        expect(await reversals(none)).toStrictEqual([-480]);

        const zero = await setUp();

        await refund(zero, "r1", 0);

        expect(await reversals(zero)).toStrictEqual([-480]);
    });

    it("a chargeback takes back the whole period whatever amounts it carries", async () => {
        const t = await setUp();

        await paid(t, { eventId: "d1", kind: "chargeback", orderId: "ord_1", paidMinor: 1210, priceId: undefined, refundMinor: 363, transactionId: "tx_1" });

        expect(await reversals(t)).toStrictEqual([-480]);
        expect((await codeOf(t)).earnedMinor).toBe(0);
    });
});
