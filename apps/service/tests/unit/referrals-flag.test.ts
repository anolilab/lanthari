import { lunoraTest } from "@lunora/testing";
import { afterEach, describe, expect, it, vi } from "vitest";

import { readReferralsEnabled } from "../../lunora/lib/referrals-flag";
import { PLANS } from "../../lunora/plans";
import * as referralLink from "../../lunora/referralLink";
import * as referrals from "../../lunora/referrals";
import schema from "../../lunora/schema";

/**
 * The switch of the referral programme (`REFERRALS_ENABLED`, `lunora/lib/referrals-flag.ts`). Off unless it is `1`: no link, no host kept for the
 * self-referral check, no payout details, and nothing for a customer to read, while the platform admin still reads what was stored. The commission
 * booking in `payment.processWebhook` and the attribution at sign-up read the same switch; they need the Worker's wiring, which this harness does not
 * have, so `tests/integration/referral-creem-live.test.ts` runs them with the switch on (`.dev.vars` sets it).
 */

/** The Worker's bindings, which the switch falls back to when a call carries none: a test flips it between two steps on the same database. */
const worker = vi.hoisted(() => ({ env: {} as Record<string, string> }));

vi.mock("cloudflare:workers", () => worker);

const ROOT = "__root__";
const REFERRER = "org_referrer";
const REFERRED = "org_referred";
const PRO = PLANS.find((plan) => plan.id === "pro")!;
const KEY = { DATA_ENCRYPTION_KEY: "k".repeat(40) };
const FIRST_PAYMENT = Date.UTC(2026, 11, 1, 12);
const owner = { activeOrganizationId: REFERRER, orgRole: "owner", userId: "u1" };
const platform = { appRole: "admin", userId: "admin_1" };
const details = { holder: "Max Muster", iban: "DE89 3704 0044 0532 0130 00" };

let opened: { close: () => void }[] = [];

const open = (env: Record<string, string>, shardKey: string) => {
    const t = lunoraTest(schema, { env, shardKey });

    opened.push(t);

    return t;
};

const book = (t: ReturnType<typeof open>, overrides: Record<string, unknown>) =>
    t.run((ctx) =>
        ctx.runMutation(referrals.recordPayment, {
            at: Date.now(),
            eventId: "evt_1",
            kind: "paid",
            priceId: PRO.priceId,
            provider: "creem",
            referenceId: REFERRED,
            subscriptionId: "sub_1",
            ...overrides,
        } as never),
    );

afterEach(() => {
    worker.env = {};

    for (const t of opened) {
        t.close();
    }

    opened = [];
});

describe("the referral switch", () => {
    it("is on only for 1", async () => {
        for (const value of [undefined, "", "0", "true", "yes", " 1"]) {
            expect(await readReferralsEnabled({ env: value === undefined ? {} : { REFERRALS_ENABLED: value } }), String(value)).toBe(false);
        }

        expect(await readReferralsEnabled({ env: { REFERRALS_ENABLED: "1" } })).toBe(true);
    });
});

describe("with the switch off", () => {
    it("hands out no link, and refuses before it asks for a verified site", async () => {
        const t = open({ ...KEY, PAID_PLANS_ENABLED: "1" }, REFERRER);

        await expect(t.withIdentity(owner).mutation(referralLink.request, {})).rejects.toMatchObject({ code: "NOT_FOUND" });
    });

    it("shows a customer nothing and keeps no payout details", async () => {
        const t = open(KEY, ROOT);

        await expect(t.withIdentity(owner).query(referrals.mine, {})).rejects.toMatchObject({ code: "NOT_FOUND" });
        await expect(t.withIdentity(owner).action(referrals.savePayoutDetails, details)).rejects.toMatchObject({ code: "NOT_FOUND" });
        await expect(t.withIdentity(owner).action(referrals.payoutDetails, {})).rejects.toMatchObject({ code: "NOT_FOUND" });
        expect(await t.run((ctx) => ctx.db.query("payout_details").collect())).toHaveLength(0);
    });

    it("keeps no website address for the self-referral check, except of an organisation already in a referral", async () => {
        const t = open(KEY, ROOT);

        await t.run((ctx) => ctx.runMutation(referrals.noteHost, { host: "kunde.example.de", organizationId: REFERRER }));

        expect(await t.run((ctx) => ctx.db.query("org_hosts").collect())).toHaveLength(0);

        worker.env = { REFERRALS_ENABLED: "1" };

        const { code } = await t.run((ctx) => ctx.runMutation(referrals.register, { hosts: ["referrer.example.de"], organizationId: REFERRER }));

        await t.run((ctx) => ctx.runMutation(referrals.attribute, { code: code!, organizationId: REFERRED }));
        worker.env = {};

        const before = (await t.run((ctx) => ctx.db.query("org_hosts").collect())).length;

        // Both sides of a referral are compared by the rule, so a host verified by either while the switch is off is kept.
        await t.run((ctx) => ctx.runMutation(referrals.noteHost, { host: "shared.example.de", organizationId: REFERRED }));
        await t.run((ctx) => ctx.runMutation(referrals.noteHost, { host: "other.example.de", organizationId: "org_stranger" }));

        expect((await t.run((ctx) => ctx.db.query("org_hosts").collect())).length).toBe(before + 1);
    });

    it("still lets the platform admin read what was stored", async () => {
        const t = open(KEY, ROOT);

        await expect(t.withIdentity(platform).query(referrals.adminPartners, { month: "2026-12" })).resolves.toMatchObject({ rows: [] });
    });

    it("refuses a role that may not use the programme before it says the programme is off", async () => {
        const t = open(KEY, ROOT);

        await expect(t.withIdentity({ ...owner, orgRole: "member" }).query(referrals.mine, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
});

describe("with the switch on", () => {
    it("keeps the website address and shows the page", async () => {
        const t = open({ ...KEY, REFERRALS_ENABLED: "1" }, ROOT);

        await t.run((ctx) => ctx.runMutation(referrals.noteHost, { host: "kunde.example.de", organizationId: REFERRER }));

        expect(await t.run((ctx) => ctx.db.query("org_hosts").collect())).toHaveLength(1);
        await expect(t.withIdentity(owner).query(referrals.mine, {})).resolves.toMatchObject({ signedUp: 0 });
    });

    it("asks for a verified site once the link is allowed", async () => {
        const t = open({ ...KEY, PAID_PLANS_ENABLED: "1", REFERRALS_ENABLED: "1" }, REFERRER);

        await expect(t.withIdentity(owner).mutation(referralLink.request, {})).rejects.toMatchObject({ code: "UNPROCESSABLE" });
    });
});

/** A referrer with a code and a referred organisation, set up while the switch is on. */
const referred = async (t: ReturnType<typeof open>): Promise<string> => {
    worker.env = { REFERRALS_ENABLED: "1" };

    const { code } = await t.run((ctx) => ctx.runMutation(referrals.register, { hosts: ["referrer.example.de"], organizationId: REFERRER }));

    await t.run((ctx) => ctx.runMutation(referrals.attribute, { code: code!, organizationId: REFERRED }));

    return code!;
};

const rows = (t: ReturnType<typeof open>) => t.run((ctx) => ctx.db.query("referral_commissions").collect());

describe("the ledger and the attribution", () => {
    it("attributes no code while the switch is off, so a payment of that organisation is not a referral's", async () => {
        const t = open(KEY, ROOT);

        worker.env = { REFERRALS_ENABLED: "1" };

        const { code } = await t.run((ctx) => ctx.runMutation(referrals.register, { hosts: ["referrer.example.de"], organizationId: REFERRER }));

        worker.env = {};

        expect(await t.run((ctx) => ctx.runMutation(referrals.attribute, { code: code!, organizationId: REFERRED }))).toStrictEqual({ attributed: false });
        expect(await t.run((ctx) => ctx.db.query("referrals").collect())).toHaveLength(0);
        expect(await book(t, {})).toMatchObject({ outcome: "not-referred" });
        expect(await rows(t)).toHaveLength(0);
    });

    it("books a referred organisation's payment as a row of 0 while it is off, and takes nothing back for a refund of that payment", async () => {
        const t = open(KEY, ROOT);

        await referred(t);
        expect(await book(t, { eventId: "evt_1", transactionId: "tx_1" })).toMatchObject({ outcome: "booked" });

        worker.env = {};

        expect(await book(t, { eventId: "evt_2", periodStart: Date.now() + 31 * 24 * 60 * 60 * 1000, transactionId: "tx_2" })).toMatchObject({
            outcome: "programme-off",
        });
        // The refund names the payment made while the programme was off: it must not reach the commission of the one before.
        expect(await book(t, { eventId: "evt_3", kind: "refund", priceId: undefined, transactionId: "tx_2" })).toMatchObject({ outcome: "not-earned" });

        const ledger = await rows(t);

        expect(ledger.find((row) => row.transactionId === "tx_2")).toMatchObject({ amountMinor: 0, notEarned: "programme-off" });
        expect(ledger.reduce((sum, row) => sum + row.amountMinor - (row.reversedMinor ?? 0), 0)).toBeGreaterThan(0);
    });

    it("still takes back what was booked while it was on, for a refund that names that payment", async () => {
        const t = open(KEY, ROOT);

        await referred(t);
        expect(await book(t, { eventId: "evt_1", transactionId: "tx_1" })).toMatchObject({ outcome: "booked" });

        worker.env = {};

        expect(await book(t, { eventId: "evt_2", kind: "refund", priceId: undefined, transactionId: "tx_1" })).toMatchObject({ outcome: "booked" });
        expect((await rows(t)).reduce((sum, row) => sum + row.amountMinor, 0)).toBe(0);
    });

    it("starts the 12 months with a first payment made while it is off", async () => {
        const t = open(KEY, ROOT);

        await referred(t);

        worker.env = {};

        await book(t, { at: FIRST_PAYMENT, eventId: "evt_1" });

        expect((await t.run((ctx) => ctx.db.query("referrals").collect()))[0]).toMatchObject({ firstPaidAt: FIRST_PAYMENT });
    });
});
