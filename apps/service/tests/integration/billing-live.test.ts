import { readFileSync } from "node:fs";

import { waitForMail } from "@lunora/mail/testing";
import { describe, expect, it } from "vitest";

import type { Session } from "./harness";
import { BASE, clearOrganizations, createOrganization, rpc, serverUp, signIn } from "./harness";

/*
 * Billing end to end on the dev payment provider (`lunora/payment/dev-provider.ts`): its checkout and portal pages post
 * the provider's events through the real webhook path, so plans, seats and the failed-payment mail run as in production.
 */

const up = await serverUp();
const devVars = ((): string => {
    try {
        return readFileSync(".dev.vars", "utf8");
    } catch {
        return "";
    }
})();
const value = (name: string): string => new RegExp(`^${name}=(.+)$`, "m").exec(devVars)?.[1]?.trim().replaceAll(/^"|"$/g, "") ?? "";
const adminToken = value("LUNORA_ADMIN_TOKEN");
const devPayments = value("PAYMENT_PROVIDER") === "dev";

const invite = async (owner: Session, organizationId: string, email: string): Promise<number> => {
    const response = await fetch(`${BASE}/api/auth/organization/invite-member`, {
        body: JSON.stringify({ email, organizationId, role: "member" }),
        headers: { "content-type": "application/json", cookie: owner.cookie, origin: BASE },
        method: "POST",
    });

    return response.status;
};

/** Presses a button on a dev provider page, as the browser's form would. */
const press = async (url: string, fields: Record<string, string>): Promise<Response> =>
    fetch(url, { body: new URLSearchParams(fields), method: "POST", redirect: "manual" });

interface Row {
    cancelAtPeriodEnd: boolean;
    priceId: string;
    providerSubscriptionId: string;
    state: string;
}

const subscriptions = async (owner: Session): Promise<Row[]> => {
    const result = await rpc<Row[]>(owner, "payment:mySubscriptions", {});

    expect(result.ok, result.message).toBe(true);

    return result.value ?? [];
};

/** The organisation's plan as its shard sees it, once it reads `want` or after about ten seconds. */
const planOf = async (owner: Session, organizationId: string, want: string): Promise<string | undefined> => {
    let plan: string | undefined;

    for (let attempt = 0; attempt < 20 && plan !== want; attempt += 1) {
        plan = (await rpc<{ plan: string }>(owner, "sites:list", {}, organizationId)).value?.plan;

        if (plan !== want) {
            await new Promise((resolve) => setTimeout(resolve, 500));
        }
    }

    return plan;
};

describe.skipIf(!up || !devPayments || adminToken === "")("billing through the dev payment provider (real dev worker)", () => {
    it("an upgrade adds seats; a failed payment mails the owner; renewal, the end of the grace and a cancellation move the plan", async () => {
        const stamp = Date.now().toString(36);
        const ownerEmail = "it-billing-owner@example.com";
        const owner = await signIn(ownerEmail, "Billing Owner");
        const organizationId = await createOrganization(owner, "Billing Agentur");

        // Free: one seat, so an invitation is refused.
        expect(await invite(owner, organizationId, `it-billing-a-${stamp}@example.com`)).toBe(403);

        // Checkout on the dev provider; paying sends subscription.active through the webhook path.
        const checkout = await rpc<{ url: string }>(owner, "payment:checkout", { priceId: "prod_agency" });

        expect(checkout.ok, checkout.message).toBe(true);
        expect(checkout.value?.url).toMatch(`${BASE}/dev/checkout/`);

        const paid = await press(checkout.value?.url ?? "", { action: "pay" });

        expect(paid.status).toBe(303);
        expect(paid.headers.get("location")).toBe(`${BASE}/settings/billing?checkout=success`);
        expect(await subscriptions(owner)).toMatchObject([{ priceId: "prod_agency", state: "active" }]);

        // Agency: the seat limit lifts.
        expect(await invite(owner, organizationId, `it-billing-a-${stamp}@example.com`)).toBe(200);

        const portal = await rpc<{ url: string }>(owner, "payment:portal", {});

        expect(portal.ok, portal.message).toBe(true);

        const portalUrl = new URL(portal.value?.url ?? "");
        const sig = portalUrl.searchParams.get("sig") ?? "";
        const [row] = await subscriptions(owner);
        const subscription = row?.providerSubscriptionId ?? "";

        // A downgrade to Pro (three sites) pauses the sites past its limit, and deletes none.
        const seeded = await rpc(
            owner,
            "dev:seedDemo",
            { sites: ["a", "b", "c", "d"].map((letter) => ({ address: `downgrade-${letter}.de`, name: `Downgrade ${letter}`, reports: [], verified: true })) },
            organizationId,
        );

        expect(seeded.ok, seeded.message).toBe(true);

        await press(portalUrl.href, { action: "change-plan", price: "prod_pro", sig, subscription });

        expect(await planOf(owner, organizationId, "pro")).toBe("pro");

        const sites = (await rpc<{ sites: { site: { pauseReason?: string | null; paused: boolean } }[] }>(owner, "sites:list", {}, organizationId)).value?.sites ?? [];

        expect(sites).toHaveLength(4);
        expect(sites.filter((entry) => entry.site.paused && entry.site.pauseReason === "plan")).toHaveLength(1);

        // Cancelling at the end of the period keeps the plan until then, and can be taken back.
        await press(portalUrl.href, { action: "cancel-at-end", sig, subscription });

        expect(await subscriptions(owner)).toMatchObject([{ cancelAtPeriodEnd: true, state: "active" }]);
        expect(await planOf(owner, organizationId, "pro")).toBe("pro");

        await press(portalUrl.href, { action: "resume", sig, subscription });

        expect(await subscriptions(owner)).toMatchObject([{ cancelAtPeriodEnd: false }]);

        // A failed renewal turns the subscription past due and mails the owner once.
        expect((await press(portalUrl.href, { action: "payment-fails", sig, subscription })).status).toBe(303);
        expect(await subscriptions(owner)).toMatchObject([{ state: "past_due" }]);

        const mail = await waitForMail({ adminToken, baseUrl: BASE, subjectMatch: "fehlgeschlagen", timeoutMs: 30_000, to: ownerEmail });

        expect(mail.subject).toContain("Billing Agentur");

        // The feed says so once, without a person, and the plan changes are there too (owners see billing events).
        let actions: string[] = [];

        for (let attempt = 0; attempt < 20 && !actions.includes("payment.failed"); attempt += 1) {
            actions = ((await rpc<{ entries: { action: string }[] }>(owner, "activity:forOrganization", {}, organizationId)).value?.entries ?? []).map((entry) => entry.action);

            if (!actions.includes("payment.failed")) {
                await new Promise((resolve) => setTimeout(resolve, 250));
            }
        }

        expect(actions.filter((action) => action === "payment.failed")).toHaveLength(1);
        expect(actions).toContain("plan.changed");

        // Paid again, then cancelled: back on the free plan.
        await press(portalUrl.href, { action: "renew", sig, subscription });

        expect(await subscriptions(owner)).toMatchObject([{ state: "active" }]);
        expect(await planOf(owner, organizationId, "pro")).toBe("pro");

        // The dev clock for billing: a period unpaid for longer than the grace drops the organisation to Free.
        await press(portalUrl.href, { action: "grace-ends", sig, subscription });

        expect(await planOf(owner, organizationId, "free")).toBe("free");

        await press(portalUrl.href, { action: "cancel-now", sig, subscription });

        expect(await subscriptions(owner)).toMatchObject([{ state: "canceled" }]);

        await clearOrganizations(owner);
    });
});
