import { createHmac } from "node:crypto";

import { createCreemAdapter } from "@lunora/payment/creem";
import { lunoraTest } from "@lunora/testing";
import { describe, expect, it } from "vitest";

import * as billingNotices from "../../lunora/billing-notices";
import { GRACE_MS } from "../../lunora/lib/billing";
import { isOwnerOrAdmin, notifyPastDue, pastDueMail } from "../../lunora/lib/past-due-notice";
import type { NoticeDeps } from "../../lunora/lib/past-due-notice";
import schema from "../../lunora/schema";

const SECRET = "whsec_test";
const adapter = createCreemAdapter({ client: () => ({ checkouts: {}, customers: {}, subscriptions: {} }), webhookSecret: SECRET });
const PERIOD_END = Date.parse("2026-12-30T00:00:00.000Z");

const signedPastDue = async (eventId: string) => {
    const payload = JSON.stringify({
        created_at: 1_700_000_000_000,
        eventType: "subscription.past_due",
        id: eventId,
        object: { current_period_end_date: "2026-12-30T00:00:00.000Z", customer: { id: "cust_1" }, id: "sub_1", metadata: { referenceId: "org_1" }, product: { id: "prod_pro" }, status: "past_due" },
    });

    return adapter.parseWebhook({ headers: new Headers({ "creem-signature": createHmac("sha256", SECRET).update(payload).digest("hex") }), payload });
};

/** The organisation as the webhook path sees it after the signed event: one past-due subscription. */
const deps = (overrides: Partial<NoticeDeps> = {}) => {
    const claimed = new Set<string>();
    const sent: { subject: string; text: string; to: string }[] = [];
    const base: NoticeDeps = {
        appUrl: "https://app.example",
        claim: async (key) => !claimed.has(key) && Boolean(claimed.add(key)),
        listSubscriptions: async () => [{ currentPeriodEnd: PERIOD_END, id: "sub_1", priceId: "prod_pro", state: "past_due" }],
        planName: () => "Pro",
        recipients: async () => ({ emails: ["owner@example.de", "admin@example.de"], name: "Muster GmbH" }),
        release: async (key) => {
            claimed.delete(key);
        },
        send: async (mail) => {
            sent.push(mail);
        },
    };

    return { claimed, deps: { ...base, ...overrides }, sent };
};

describe("failed payment mail", () => {
    it("mails every owner and admin once, with the grace end and the billing link, after a signed past-due event", async () => {
        const parsed = await signedPastDue("evt_1");
        const { deps: d, sent } = deps();

        expect(parsed).toMatchObject({ referenceId: "org_1", type: "subscription.past_due" });
        expect(await notifyPastDue(d, parsed.referenceId as string)).toEqual({ sent: 2 });
        expect(sent.map((mail) => mail.to)).toEqual(["owner@example.de", "admin@example.de"]);
        expect(sent[0]?.subject).toBe("Muster GmbH: Zahlung für Pro fehlgeschlagen / payment failed");
        expect(sent[0]?.text).toContain("6. Januar 2027");
        expect(sent[0]?.text).toContain("https://app.example/settings/billing");
        expect(PERIOD_END + GRACE_MS).toBe(Date.parse("2027-01-06T00:00:00.000Z"));
    });

    it("a redelivered event and the provider's retries send nothing more", async () => {
        const { deps: d, sent } = deps();

        await notifyPastDue(d, "org_1");
        await signedPastDue("evt_2");
        await notifyPastDue(d, "org_1");
        await notifyPastDue(d, "org_1");

        expect(sent).toHaveLength(2);
    });

    it("a payment that recovers and fails again in a later period is a new incident", async () => {
        const { deps: d, sent } = deps();
        let periodEnd = PERIOD_END;

        const later = { ...d, listSubscriptions: async () => [{ currentPeriodEnd: periodEnd, id: "sub_1", priceId: "prod_pro", state: "past_due" }] };

        await notifyPastDue(later, "org_1");
        periodEnd += 30 * 24 * 3_600_000;
        await notifyPastDue(later, "org_1");

        expect(sent).toHaveLength(4);
    });

    it("says nothing when no subscription is past due", async () => {
        const { deps: d, sent } = deps({ listSubscriptions: async () => [{ currentPeriodEnd: PERIOD_END, id: "sub_1", priceId: "prod_pro", state: "active" }] });

        expect(await notifyPastDue(d, "org_1")).toEqual({ sent: 0 });
        expect(sent).toHaveLength(0);
    });

    it("gives the claim back when nothing went out, so the retry sends", async () => {
        let failing = true;
        const { deps: d, sent } = deps({
            send: async (mail) => {
                if (failing) {
                    throw new Error("mail down");
                }

                sent.push(mail);
            },
        });

        await expect(notifyPastDue(d, "org_1")).rejects.toThrow("mail down");

        failing = false;

        expect(await notifyPastDue(d, "org_1")).toEqual({ sent: 2 });
    });

    it("without a period end there is no grace to announce", () => {
        expect(pastDueMail({ billingUrl: "https://app.example/settings/billing", organizationName: "X", planName: "Pro" }).text).toContain("auf Free zurückgestellt");
    });

    it("owners and admins only, including comma-joined roles", () => {
        expect(["owner", "admin", "admin,member", "member", "viewer"].map(isOwnerOrAdmin)).toEqual([true, true, true, false, false]);
    });
});

describe("billing notice claim", () => {
    it("is taken once per key and can be given back", async () => {
        const t = lunoraTest(schema, {});

        try {
            expect(await t.run((ctx) => ctx.runMutation(billingNotices.claim, { key: "k" }))).toBe(true);
            expect(await t.run((ctx) => ctx.runMutation(billingNotices.claim, { key: "k" }))).toBe(false);
            await t.run((ctx) => ctx.runMutation(billingNotices.release, { key: "k" }));
            expect(await t.run((ctx) => ctx.runMutation(billingNotices.claim, { key: "k" }))).toBe(true);
        } finally {
            t.close();
        }
    });
});
